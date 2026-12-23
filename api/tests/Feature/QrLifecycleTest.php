<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\HotelStatus;
use App\Enums\QrTokenStatus;
use App\Models\GuestAccessToken;
use App\Models\HotelRequest;
use App\Models\Room;
use App\Models\RoomQrToken;
use App\Services\QrCodeService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\Scenario;
use Tests\TestCase;

class QrLifecycleTest extends TestCase
{
    use RefreshDatabase;

    public function test_creating_a_room_generates_a_unique_unguessable_qr_code(): void
    {
        $world = Scenario::make('qr-create');
        $admin = $world->admin->createToken('t')->plainTextToken;

        $created = $this->withToken($admin)->postJson('/api/v1/admin/rooms', [
            'number' => '202',
            'floor' => '2',
            'room_type' => 'Suite',
            'is_active' => true,
        ])->assertCreated();

        $code = $created->json('data.qr.public_code');
        $this->assertIsString($code);
        $this->assertMatchesRegularExpression('/^[a-f0-9]{48}$/', $code);
        $this->assertNotSame('202', $code);
        $this->assertStringContainsString('/h/qr-create/r/'.$code, (string) $created->json('data.qr.url'));
        $this->assertNotSame($world->roomCode, $code);

        $again = $this->withToken($admin)->postJson('/api/v1/admin/rooms/'.$created->json('data.id').'/qr-code', [
            'action' => 'issue',
        ])->assertOk();
        $this->assertSame($code, $again->json('data.qr.public_code'));
        $this->assertSame(1, RoomQrToken::query()->where('room_id', $created->json('data.id'))->where('status', QrTokenStatus::Active)->count());
    }

    public function test_valid_qr_opens_the_correct_room_and_invalid_codes_are_rejected(): void
    {
        $world = Scenario::make('qr-open');
        $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $world->roomCode,
        ])->assertCreated()->assertJsonPath('data.room.number', '101');

        $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        ])->assertNotFound()->assertJsonPath('code', 'qr_invalid');
    }

    public function test_inactive_rooms_hotels_and_revoked_codes_cannot_open_a_session(): void
    {
        $world = Scenario::make('qr-block');
        $world->room->forceFill(['is_active' => false])->save();
        $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $world->roomCode,
        ])->assertNotFound()->assertJsonPath('code', 'qr_revoked');

        $world->room->forceFill(['is_active' => true])->save();
        $world->hotel->forceFill(['status' => HotelStatus::Deactivated])->save();
        $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $world->roomCode,
        ])->assertNotFound()->assertJsonPath('code', 'qr_invalid');

        $world->hotel->forceFill(['status' => HotelStatus::Active])->save();
        $world->room->activeQr->forceFill(['status' => QrTokenStatus::Revoked, 'revoked_at' => now()])->save();
        $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $world->roomCode,
        ])->assertNotFound()->assertJsonPath('message', 'This room link is no longer active.');
    }

    public function test_guest_sessions_expire_and_can_be_revoked(): void
    {
        $world = Scenario::make('qr-session');
        $token = $this->guest($world);
        $this->withHeader('X-Guest-Token', $token)->getJson('/api/v1/guest/context')->assertOk();

        GuestAccessToken::query()->where('token_hash', hash('sha256', $token))->update([
            'expires_at' => now()->subMinute(),
        ]);
        $this->withHeader('X-Guest-Token', $token)
            ->getJson('/api/v1/guest/context')
            ->assertUnauthorized()
            ->assertJsonPath('code', 'session_expired');

        $fresh = $this->guest($world);
        $this->withToken($world->admin->createToken('t')->plainTextToken)
            ->postJson('/api/v1/admin/rooms/'.$world->room->id.'/sessions/revoke')
            ->assertOk();
        $this->withHeader('X-Guest-Token', $fresh)
            ->getJson('/api/v1/guest/context')
            ->assertUnauthorized()
            ->assertJsonPath('code', 'session_revoked');
    }

    public function test_guests_cannot_read_another_rooms_requests(): void
    {
        $world = Scenario::make('qr-private');
        $otherRoom = Room::query()->create([
            'hotel_id' => $world->hotel->id,
            'number' => '102',
            'is_active' => true,
        ]);
        $otherCode = app(QrCodeService::class)->issue($otherRoom, $world->admin)->public_code;

        $first = $this->guest($world);
        $reference = $this->withHeader('X-Guest-Token', $first)->postJson('/api/v1/guest/requests', [
            'type' => 'service',
            'service_id' => $world->towels->id,
            'quantity' => 1,
        ])->assertCreated()->json('data.reference');

        $second = $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $otherCode,
        ])->assertCreated()->json('data.token');

        $this->withHeader('X-Guest-Token', $second)->getJson('/api/v1/guest/requests/'.$reference)->assertNotFound();
        $this->withHeader('X-Guest-Token', $first)->getJson('/api/v1/guest/requests/'.$reference)->assertOk();
    }

    public function test_hotel_isolation_and_qr_authorization(): void
    {
        $aurora = Scenario::make('qr-aurora');
        $harbour = Scenario::make('qr-harbour');

        $this->withToken($harbour->admin->createToken('t')->plainTextToken)
            ->getJson('/api/v1/admin/rooms/'.$aurora->room->id.'/qr-code.png')
            ->assertNotFound();
        $this->withToken($harbour->admin->createToken('t')->plainTextToken)
            ->postJson('/api/v1/admin/rooms/'.$aurora->room->id.'/qr-code', ['action' => 'reissue'])
            ->assertNotFound();
        $this->withToken($aurora->reception->createToken('t')->plainTextToken)
            ->postJson('/api/v1/admin/rooms/'.$aurora->room->id.'/qr-code', ['action' => 'reissue'])
            ->assertForbidden();
        $this->withToken($aurora->admin->createToken('t')->plainTextToken)
            ->postJson('/api/v1/admin/rooms/'.$aurora->room->id.'/qr-code', ['action' => 'reissue'])
            ->assertOk();
    }

    public function test_reissue_invalidates_the_old_qr_and_guest_session(): void
    {
        $world = Scenario::make('qr-reissue');
        $oldCode = $world->roomCode;
        $guest = $this->guest($world);

        $reissued = $this->withToken($world->admin->createToken('t')->plainTextToken)
            ->postJson('/api/v1/admin/rooms/'.$world->room->id.'/qr-code', ['action' => 'reissue'])
            ->assertOk();
        $newCode = $reissued->json('data.qr.public_code');
        $this->assertNotSame($oldCode, $newCode);

        $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $oldCode,
        ])->assertNotFound();
        $this->withHeader('X-Guest-Token', $guest)->getJson('/api/v1/guest/context')->assertUnauthorized();
        $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $newCode,
        ])->assertCreated();

        $this->assertSame(1, RoomQrToken::query()->where('room_id', $world->room->id)->where('status', QrTokenStatus::Active)->count());
        $this->assertGreaterThan(1, RoomQrToken::query()->where('room_id', $world->room->id)->count());

        $history = $this->withToken($world->admin->createToken('t')->plainTextToken)
            ->getJson('/api/v1/admin/rooms/'.$world->room->id.'/qr-history')
            ->assertOk();
        $this->assertGreaterThanOrEqual(2, count($history->json('data')));
    }

    public function test_duplicate_and_repeated_issue_calls_keep_one_active_qr(): void
    {
        $world = Scenario::make('qr-lock');
        $service = app(QrCodeService::class);
        $first = $service->issue($world->room, $world->admin);
        $second = $service->issue($world->room, $world->admin);
        $this->assertSame($first->id, $second->id);
        $this->assertSame(1, RoomQrToken::query()->where('room_id', $world->room->id)->where('status', QrTokenStatus::Active)->count());
    }

    public function test_bulk_generation_download_and_print_assets_work(): void
    {
        $world = Scenario::make('qr-bulk');
        $missing = Room::query()->create([
            'hotel_id' => $world->hotel->id,
            'number' => '303',
            'is_active' => true,
        ]);
        $admin = $world->admin->createToken('t')->plainTextToken;

        $this->withToken($admin)->postJson('/api/v1/admin/rooms/qr-codes/generate')
            ->assertOk()
            ->assertJsonPath('data.issued', 1);
        $this->assertNotNull($missing->fresh()->activeQr);

        $world->hotel->forceFill([
            'name' => 'Aurora Suites Lagos Waterfront Conference Hotel',
            'address' => '12 Marina Road, Victoria Island, Lagos, Nigeria',
        ])->save();
        $png = $this->withToken($admin)->get('/api/v1/admin/rooms/'.$world->room->id.'/qr-code.png')->assertOk();
        $this->assertStringStartsWith("\x89PNG", $png->getContent());
        $size = getimagesizefromstring($png->getContent());
        $this->assertNotFalse($size);
        $this->assertSame(800, $size[0]);
        $this->assertSame(1120, $size[1]);

        $svg = $this->withToken($admin)->get('/api/v1/admin/rooms/'.$world->room->id.'/qr-code.svg')->assertOk();
        $this->assertStringContainsString('<svg', $svg->getContent());

        $zip = $this->withToken($admin)->get('/api/v1/admin/rooms/qr-codes.zip')->assertOk();
        $this->assertSame('application/zip', $zip->headers->get('content-type'));
    }

    public function test_admin_can_search_rooms_and_complete_the_guest_journey(): void
    {
        $world = Scenario::make('qr-journey');
        $admin = $world->admin->createToken('t')->plainTextToken;

        $created = $this->withToken($admin)->postJson('/api/v1/admin/rooms', [
            'number' => '404',
            'floor' => '4',
            'room_type' => 'Standard',
            'is_active' => true,
        ])->assertCreated();
        $roomId = $created->json('data.id');
        $code = $created->json('data.qr.public_code');

        $this->withToken($admin)->getJson('/api/v1/admin/rooms?q=404')
            ->assertOk()
            ->assertJsonPath('data.0.number', '404');

        $this->withToken($admin)->get('/api/v1/admin/rooms/'.$roomId.'/qr-code.png')->assertOk();
        $this->withToken($admin)->get('/api/v1/admin/rooms/'.$roomId.'/qr-code.svg')->assertOk();

        $guest = $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $code,
        ])->assertCreated()->json('data.token');

        $this->withHeader('X-Guest-Token', $guest)->getJson('/api/v1/guest/context')
            ->assertOk()
            ->assertJsonPath('data.room.number', '404');

        $reference = $this->withHeader('X-Guest-Token', $guest)->postJson('/api/v1/guest/requests', [
            'type' => 'service',
            'service_id' => $world->towels->id,
            'quantity' => 1,
        ])->assertCreated()->json('data.reference');

        $request = HotelRequest::query()->where('reference', $reference)->firstOrFail();
        $this->assertSame((int) $roomId, (int) $request->room_id);

        $this->withToken($world->reception->createToken('t')->plainTextToken)
            ->getJson('/api/v1/staff/requests/'.$request->id)
            ->assertOk()
            ->assertJsonPath('data.room.number', '404');
    }

    public function test_room_list_is_paged_and_filtered(): void
    {
        $world = Scenario::make('qr-page');
        for ($i = 1; $i <= 3; $i++) {
            Room::query()->create([
                'hotel_id' => $world->hotel->id,
                'number' => '50'.$i,
                'is_active' => true,
            ]);
        }

        $this->withToken($world->admin->createToken('t')->plainTextToken)
            ->getJson('/api/v1/admin/rooms?per_page=2')
            ->assertOk()
            ->assertJsonPath('meta.per_page', 2)
            ->assertJsonCount(2, 'data');
    }

    private function guest(Scenario $world): string
    {
        return $this->postJson('/api/v1/guest/sessions', [
            'hotel_code' => $world->hotel->public_code,
            'room_code' => $world->roomCode,
        ])->assertCreated()->json('data.token');
    }
}
