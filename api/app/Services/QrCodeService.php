<?php

declare(strict_types=1);

namespace App\Services;

use App\Enums\QrTokenStatus;
use App\Models\GuestAccessToken;
use App\Models\Hotel;
use App\Models\Room;
use App\Models\RoomQrToken;
use App\Models\User;
use chillerlan\QRCode\Common\EccLevel;
use chillerlan\QRCode\Output\QRGdImagePNG;
use chillerlan\QRCode\Output\QRMarkupSVG;
use chillerlan\QRCode\QRCode;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

final class QrCodeService
{
    public function issue(
        Room $room,
        User $actor,
        ?string $ip = null
    ): RoomQrToken {
        return DB::transaction(function () use ($room, $actor, $ip) {
            $lockedRoom = Room::query()
                ->whereKey($room->id)
                ->lockForUpdate()
                ->firstOrFail();

            $existing = $lockedRoom->activeQr()->first();

            if ($existing instanceof RoomQrToken) {
                return $existing;
            }

            return $this->create(
                $lockedRoom,
                $actor,
                'qr.issued',
                $ip
            );
        });
    }

    public function reissue(
        Room $room,
        User $actor,
        ?string $ip = null
    ): RoomQrToken {
        return DB::transaction(function () use ($room, $actor, $ip) {
            $lockedRoom = Room::query()
                ->whereKey($room->id)
                ->lockForUpdate()
                ->firstOrFail();

            $this->revokeActive(
                $lockedRoom,
                $actor,
                $ip,
                false
            );
            $this->revokeSessions($lockedRoom);

            return $this->create(
                $lockedRoom,
                $actor,
                'qr.reissued',
                $ip
            );
        });
    }

    public function revoke(
        Room $room,
        User $actor,
        ?string $ip = null
    ): void {
        DB::transaction(function () use ($room, $actor, $ip) {
            $lockedRoom = Room::query()
                ->whereKey($room->id)
                ->lockForUpdate()
                ->firstOrFail();

            $this->revokeActive(
                $lockedRoom,
                $actor,
                $ip,
                true
            );
            $this->revokeSessions($lockedRoom);
        });
    }

    public function revokeSessions(Room $room): void
    {
        GuestAccessToken::query()
            ->where('room_id', $room->id)
            ->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);
    }

    public function url(
        Hotel $hotel,
        RoomQrToken $token
    ): string {
        return rtrim(
            (string) config('hotel.frontend_url'),
            '/'
        )
            . '/h/' . $hotel->public_code
            . '/r/' . $token->public_code;
    }

    public function svg(string $contents): string
    {
        $rendered = $this->render(
            $contents,
            QRMarkupSVG::class
        );

        if (!str_contains($rendered, '<svg')) {
            throw new RuntimeException(
                'QR renderer did not return SVG.'
            );
        }

        return $rendered;
    }

    public function png(string $contents): string
    {
        $rendered = $this->render(
            $contents,
            QRGdImagePNG::class
        );

        if (!str_starts_with($rendered, "\x89PNG")) {
            throw new RuntimeException(
                'QR renderer did not return PNG.'
            );
        }

        return $rendered;
    }

    public function cardPng(Hotel $hotel, Room $room, RoomQrToken $token): string
    {
        if (! extension_loaded('gd')) {
            throw new RuntimeException('PNG cards need the PHP gd extension.');
        }

        $canvas = imagecreatetruecolor(800, 1120);
        if ($canvas === false) {
            throw new RuntimeException('Could not create the QR card.');
        }

        $white = imagecolorallocate($canvas, 255, 255, 255);
        $navy = imagecolorallocate($canvas, 16, 36, 62);
        $muted = imagecolorallocate($canvas, 95, 88, 78);
        imagefilledrectangle($canvas, 0, 0, 799, 1119, $white);

        $y = 48;
        $logo = $this->logoImage($hotel);
        if ($logo !== null) {
            $this->pasteContained($canvas, $logo, 340, $y, 120, 120);
            imagedestroy($logo);
            $y += 140;
        }

        $y = $this->drawCentered($canvas, $hotel->name, $y, 28, $navy, true);
        $y = $this->drawCentered($canvas, 'Room '.$room->number, $y + 8, 26, $navy, true);

        $qr = imagecreatefromstring($this->png($this->url($hotel, $token)));
        if ($qr === false) {
            imagedestroy($canvas);
            throw new RuntimeException('Could not place the QR code on the card.');
        }
        $qrSize = 420;
        imagecopyresampled($canvas, $qr, 190, $y + 16, 0, 0, $qrSize, $qrSize, imagesx($qr), imagesy($qr));
        imagedestroy($qr);
        $y += $qrSize + 40;

        if (filled($hotel->address)) {
            $y = $this->drawCentered($canvas, (string) $hotel->address, $y, 18, $muted, false);
        }

        $this->drawCentered($canvas, 'SCAN TO REQUEST A SERVICE', $y + 18, 16, $navy, true);

        ob_start();
        imagepng($canvas);
        $png = (string) ob_get_clean();
        imagedestroy($canvas);

        if (! str_starts_with($png, "\x89PNG")) {
            throw new RuntimeException('QR card renderer did not return PNG.');
        }

        return $png;
    }

    /**
     * @param  \GdImage  $canvas
     */
    private function drawCentered($canvas, string $text, int $y, int $size, int $color, bool $bold): int
    {
        $font = $this->font($bold);
        $lines = $this->wrap($text, $font, $size, 680);
        foreach ($lines as $line) {
            if ($font !== null) {
                $box = imagettfbbox($size, 0, $font, $line);
                $width = abs(($box[2] ?? 0) - ($box[0] ?? 0));
                imagettftext($canvas, $size, 0, (int) ((800 - $width) / 2), $y + $size, $color, $font, $line);
                $y += $size + 12;
            } else {
                $width = imagefontwidth(5) * strlen($line);
                imagestring($canvas, 5, (int) ((800 - $width) / 2), $y, $line, $color);
                $y += 20;
            }
        }

        return $y;
    }

    /**
     * @return list<string>
     */
    private function wrap(string $text, ?string $font, int $size, int $maxWidth): array
    {
        $words = preg_split('/\s+/', trim($text)) ?: [];
        $lines = [];
        $current = '';
        foreach ($words as $word) {
            $trial = $current === '' ? $word : $current.' '.$word;
            if ($font !== null) {
                $box = imagettfbbox($size, 0, $font, $trial);
                $width = abs(($box[2] ?? 0) - ($box[0] ?? 0));
            } else {
                $width = imagefontwidth(5) * strlen($trial);
            }
            if ($current !== '' && $width > $maxWidth) {
                $lines[] = $current;
                $current = $word;
            } else {
                $current = $trial;
            }
        }
        if ($current !== '') {
            $lines[] = $current;
        }

        return $lines === [] ? [''] : $lines;
    }

    private function font(bool $bold): ?string
    {
        $candidates = $bold
            ? [
                'C:\\Windows\\Fonts\\arialbd.ttf',
                'C:\\Windows\\Fonts\\segoeuib.ttf',
                '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
                '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
            ]
            : [
                'C:\\Windows\\Fonts\\arial.ttf',
                'C:\\Windows\\Fonts\\segoeui.ttf',
                '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
                '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
            ];

        foreach ($candidates as $path) {
            if (is_file($path)) {
                return $path;
            }
        }

        return null;
    }

    private function logoImage(Hotel $hotel): ?\GdImage
    {
        if (! filled($hotel->logo_path)) {
            return null;
        }

        $path = Storage::disk('public')->path($hotel->logo_path);
        if (! is_file($path)) {
            return null;
        }

        $image = match (strtolower(pathinfo($path, PATHINFO_EXTENSION))) {
            'png' => @imagecreatefrompng($path),
            'jpg', 'jpeg' => @imagecreatefromjpeg($path),
            'webp' => function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($path) : false,
            default => false,
        };

        return $image instanceof \GdImage ? $image : null;
    }

    /**
     * @param  \GdImage  $canvas
     * @param  \GdImage  $logo
     */
    private function pasteContained($canvas, $logo, int $x, int $y, int $boxWidth, int $boxHeight): void
    {
        $width = imagesx($logo);
        $height = imagesy($logo);
        $scale = min($boxWidth / max($width, 1), $boxHeight / max($height, 1));
        $drawWidth = max(1, (int) round($width * $scale));
        $drawHeight = max(1, (int) round($height * $scale));
        imagecopyresampled(
            $canvas,
            $logo,
            $x + (int) (($boxWidth - $drawWidth) / 2),
            $y + (int) (($boxHeight - $drawHeight) / 2),
            0,
            0,
            $drawWidth,
            $drawHeight,
            $width,
            $height
        );
    }

    private function render(
        string $contents,
        string $output
    ): string {
        $options = [
            'outputInterface' => $output,
            'outputBase64' => false,
            'eccLevel' => EccLevel::M,
            'scale' => $output === QRGdImagePNG::class ? 12 : 8,
            'addQuietzone' => true,
        ];

        $rendered = (new QRCode($options))->render($contents);

        if (!is_string($rendered)) {
            throw new RuntimeException(
                'QR renderer returned an unexpected type.'
            );
        }

        return $rendered;
    }

    private function create(
        Room $room,
        User $actor,
        string $action,
        ?string $ip
    ): RoomQrToken {
        for ($attempt = 0; $attempt < 5; $attempt++) {
            try {
                return DB::transaction(function () use ($room, $actor, $action, $ip) {
                    $token = RoomQrToken::query()->create([
                        'hotel_id' => $room->hotel_id,
                        'room_id' => $room->id,
                        'public_code' => bin2hex(random_bytes(24)),
                        'status' => QrTokenStatus::Active,
                    ]);

                    AuditLogger::record(
                        $actor,
                        $action,
                        $token,
                        ['room_id' => $room->id],
                        $ip,
                        $room->hotel_id
                    );

                    return $token;
                });
            } catch (QueryException $exception) {
                $sqlState = (string) ($exception->errorInfo[0] ?? $exception->getCode());
                if ($sqlState !== '23505') {
                    throw $exception;
                }

                $existing = $room->activeQr()->first();
                if ($existing instanceof RoomQrToken) {
                    return $existing;
                }
            }
        }

        throw new RuntimeException('Could not allocate a unique room code.');
    }

    private function revokeActive(
        Room $room,
        User $actor,
        ?string $ip,
        bool $auditWhenMissing
    ): void {
        $active = $room->qrTokens()
            ->where('status', QrTokenStatus::Active->value)
            ->get();

        foreach ($active as $token) {
            $token->forceFill([
                'status' => QrTokenStatus::Revoked,
                'revoked_at' => now(),
            ])->save();

            AuditLogger::record(
                $actor,
                'qr.revoked',
                $token,
                ['room_id' => $room->id],
                $ip,
                $room->hotel_id
            );
        }

        if ($active->isEmpty() && $auditWhenMissing) {
            AuditLogger::record(
                $actor,
                'qr.revoke_noop',
                $room,
                [],
                $ip,
                $room->hotel_id
            );
        }
    }
}
