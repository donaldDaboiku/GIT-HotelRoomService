<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Models\HotelRequest;
use App\Models\Room;
use App\Models\RoomQrToken;
use App\Services\AuditLogger;
use App\Services\QrCodeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use ZipArchive;

class AdminRoomController extends Controller
{
    public function __construct(private readonly QrCodeService $qr) {}

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:80'],
            'status' => ['nullable', Rule::in(['active', 'inactive'])],
            'qr' => ['nullable', Rule::in(['active', 'missing'])],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);

        $query = Room::query()
            ->with('activeQr')
            ->where('hotel_id', $request->user()->hotel_id)
            ->orderBy('number');

        $search = trim((string) ($filters['q'] ?? ''));
        if ($search !== '') {
            $like = '%'.addcslashes($search, '%_\\').'%';
            $query->where(function ($inner) use ($like) {
                $inner->where('number', 'ilike', $like)
                    ->orWhere('floor', 'ilike', $like)
                    ->orWhere('room_type', 'ilike', $like);
            });
        }
        if (($filters['status'] ?? null) === 'active') {
            $query->where('is_active', true);
        }
        if (($filters['status'] ?? null) === 'inactive') {
            $query->where('is_active', false);
        }
        if (($filters['qr'] ?? null) === 'active') {
            $query->whereHas('activeQr');
        }
        if (($filters['qr'] ?? null) === 'missing') {
            $query->whereDoesntHave('activeQr');
        }

        $page = $query->paginate((int) ($filters['per_page'] ?? 50));

        return response()->json([
            'data' => $page->getCollection()->map(fn (Room $room) => $this->payload($room, $request))->values(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $room = DB::transaction(function () use ($data, $request) {
            $room = Room::query()->create([
                ...$data,
                'hotel_id' => $request->user()->hotel_id,
            ]);
            $this->qr->issue($room, $request->user(), $request->ip());
            AuditLogger::record($request->user(), 'room.created', $room, ['number' => $room->number], $request->ip(), $room->hotel_id);

            return $room;
        });

        return response()->json(['data' => $this->payload($room->load('activeQr'), $request)], 201);
    }

    public function show(Request $request, int $room): JsonResponse
    {
        return response()->json(['data' => $this->payload($this->room($request, $room)->load('activeQr'), $request)]);
    }

    public function update(Request $request, int $room): JsonResponse
    {
        $model = $this->room($request, $room);
        $wasActive = (bool) $model->is_active;
        $model->fill($this->validated($request, $model->id))->save();
        if ($wasActive && ! $model->is_active) {
            $this->qr->revokeSessions($model);
        }
        AuditLogger::record($request->user(), 'room.updated', $model, [], $request->ip(), $model->hotel_id);

        return response()->json(['data' => $this->payload($model->load('activeQr'), $request)]);
    }

    public function history(Request $request, int $room): JsonResponse
    {
        $model = $this->room($request, $room);
        $rows = HotelRequest::query()
            ->where('hotel_id', $model->hotel_id)
            ->where('room_id', $model->id)
            ->latest('submitted_at')
            ->limit(50)
            ->get(['id', 'reference', 'type', 'status', 'submitted_at', 'completed_at']);

        return response()->json([
            'data' => $rows->map(fn (HotelRequest $row) => [
                'id' => $row->id,
                'reference' => $row->reference,
                'type' => $row->type->value,
                'status' => $row->status->value,
                'submitted_at' => $row->submitted_at?->toIso8601String(),
                'completed_at' => $row->completed_at?->toIso8601String(),
            ])->values(),
        ]);
    }

    public function qrHistory(Request $request, int $room): JsonResponse
    {
        $model = $this->room($request, $room);
        $rows = $model->qrTokens()->latest('id')->get();

        return response()->json([
            'data' => $rows->map(fn (RoomQrToken $token) => [
                'id' => $token->id,
                'status' => $token->status->value,
                'public_code' => $token->public_code,
                'created_at' => $token->created_at?->toIso8601String(),
                'revoked_at' => $token->revoked_at?->toIso8601String(),
            ])->values(),
        ]);
    }

    public function qrAction(Request $request, int $room): JsonResponse
    {
        $data = $request->validate(['action' => ['required', Rule::in(['issue', 'revoke', 'reissue'])]]);
        $model = $this->room($request, $room);
        match ($data['action']) {
            'revoke' => $this->qr->revoke($model, $request->user(), $request->ip()),
            'reissue' => $this->qr->reissue($model, $request->user(), $request->ip()),
            default => $this->qr->issue($model, $request->user(), $request->ip()),
        };

        return response()->json(['data' => $this->payload($model->refresh()->load('activeQr'), $request)]);
    }

    public function revokeSessions(Request $request, int $room): JsonResponse
    {
        $model = $this->room($request, $room);
        $this->qr->revokeSessions($model);
        AuditLogger::record($request->user(), 'guest.sessions_revoked', $model, ['room_id' => $model->id], $request->ip(), $model->hotel_id);

        return response()->json(['data' => ['revoked' => true]]);
    }

    public function bulkIssue(Request $request): JsonResponse
    {
        $hotelId = $request->user()->hotel_id;
        $rooms = Room::query()
            ->where('hotel_id', $hotelId)
            ->whereDoesntHave('activeQr')
            ->orderBy('id')
            ->limit(200)
            ->get();

        $issued = 0;
        foreach ($rooms as $room) {
            $this->qr->issue($room, $request->user(), $request->ip());
            $issued++;
        }

        $remaining = Room::query()
            ->where('hotel_id', $hotelId)
            ->whereDoesntHave('activeQr')
            ->count();

        return response()->json([
            'data' => [
                'issued' => $issued,
                'remaining' => $remaining,
            ],
        ]);
    }

    public function bulkZip(Request $request): BinaryFileResponse|JsonResponse
    {
        $rooms = Room::query()
            ->with(['activeQr', 'hotel'])
            ->where('hotel_id', $request->user()->hotel_id)
            ->whereHas('activeQr')
            ->orderBy('number')
            ->get();

        if ($rooms->isEmpty()) {
            return response()->json(['message' => 'No rooms have an active QR code.'], 404);
        }
        if ($rooms->count() > 250) {
            return response()->json(['message' => 'Download at most 250 room QR codes at a time.'], 422);
        }
        if (! class_exists(ZipArchive::class)) {
            return response()->json(['message' => 'ZIP downloads are not available on this server.'], 503);
        }

        $path = tempnam(sys_get_temp_dir(), 'qrzip');
        if ($path === false) {
            return response()->json(['message' => 'Could not prepare the QR download.'], 500);
        }

        $zip = new ZipArchive;
        if ($zip->open($path, ZipArchive::OVERWRITE) !== true) {
            @unlink($path);

            return response()->json(['message' => 'Could not prepare the QR download.'], 500);
        }

        foreach ($rooms as $room) {
            $token = $room->activeQr;
            if ($token === null || $room->hotel === null) {
                continue;
            }
            $zip->addFromString(
                'room-'.$this->safeName($room->number).'.png',
                $this->qr->png($this->qr->url($room->hotel, $token)),
            );
        }
        $zip->close();

        return response()->download($path, 'room-qr-codes.zip', [
            'Content-Type' => 'application/zip',
        ])->deleteFileAfterSend(true);
    }

    public function svg(Request $request, int $room): Response
    {
        $model = $this->room($request, $room)->load('activeQr', 'hotel');
        abort_if($model->activeQr === null, 404, 'This room has no active QR code.');
        $svg = $this->qr->svg($this->qr->url($model->hotel, $model->activeQr));

        return response($svg, 200, ['Content-Type' => 'image/svg+xml']);
    }

    public function png(Request $request, int $room): Response
    {
        $model = $this->room($request, $room)->load('activeQr', 'hotel');
        abort_if($model->activeQr === null, 404, 'This room has no active QR code.');
        $png = $this->qr->png($this->qr->url($model->hotel, $model->activeQr));

        return response($png, 200, [
            'Content-Type' => 'image/png',
            'Content-Disposition' => 'attachment; filename="room-'.$this->safeName($model->number).'.png"',
        ]);
    }

    private function room(Request $request, int $id): Room
    {
        $room = Room::query()->where('hotel_id', $request->user()->hotel_id)->whereKey($id)->first();
        abort_if($room === null, 404);

        return $room;
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, ?int $ignoreId = null): array
    {
        $hotelId = $request->user()->hotel_id;

        return $request->validate([
            'number' => [
                'required',
                'string',
                'max:20',
                Rule::unique('rooms', 'number')->where('hotel_id', $hotelId)->ignore($ignoreId),
            ],
            'floor' => ['nullable', 'string', 'max:20'],
            'room_type' => ['nullable', 'string', 'max:80'],
            'is_active' => ['required', 'boolean'],
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(Room $room, Request $request): array
    {
        $token = $room->activeQr;
        $hotel = $request->user()->hotel;

        return [
            'id' => $room->id,
            'number' => $room->number,
            'floor' => $room->floor,
            'room_type' => $room->room_type,
            'is_active' => (bool) $room->is_active,
            'qr' => $token === null ? null : [
                'public_code' => $token->public_code,
                'url' => $this->qr->url($hotel, $token),
                'status' => $token->status->value,
            ],
        ];
    }

    private function safeName(string $number): string
    {
        $safe = preg_replace('/[^A-Za-z0-9._-]+/', '-', $number) ?? 'room';

        return trim($safe, '-') !== '' ? trim($safe, '-') : 'room';
    }
}
