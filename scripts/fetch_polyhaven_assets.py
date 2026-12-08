import io
import json
import math
import struct
import urllib.request
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ENV_DIR = ROOT / 'public/assets/env'
ENV_DIR.mkdir(parents=True, exist_ok=True)

HEADERS = {'User-Agent': 'NarendraModiStadiumBooking/1.0'}


def download_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def fetch_json(url: str) -> dict:
    return json.loads(download_bytes(url).decode('utf-8'))


def save_webp(raw_bytes: bytes, out_path: Path, max_dim: int = 1024, quality: int = 80):
    im = Image.open(io.BytesIO(raw_bytes))
    if max(im.size) > max_dim:
        scale = max_dim / max(im.size)
        im = im.resize(
            (max(4, int(round(im.size[0] * scale))), max(4, int(round(im.size[1] * scale)))),
            Image.Resampling.LANCZOS,
        )
    if im.mode not in ('RGB', 'RGBA'):
        im = im.convert('RGB')
    im.save(out_path, format='WEBP', quality=quality, method=6)
    print(f"Saved {out_path.name}: {out_path.stat().st_size / 1024:.1f} KB ({im.size[0]}x{im.size[1]})")


def extract_sun_direction_from_hdr(hdr_bytes: bytes) -> dict:
    """Parses Radiance RGBE .hdr header and scanlines to find brightest sun pixel direction."""
    pos = 0
    width = height = None
    while pos < len(hdr_bytes):
        nl = hdr_bytes.find(b'\n', pos)
        line = hdr_bytes[pos:nl].decode('ascii', errors='ignore').strip()
        pos = nl + 1
        if line == '':
            # Next line is resolution string e.g. "-Y 1024 +X 2048"
            nl2 = hdr_bytes.find(b'\n', pos)
            res_line = hdr_bytes[pos:nl2].decode('ascii', errors='ignore').strip()
            pos = nl2 + 1
            parts = res_line.split()
            height = int(parts[1])
            width = int(parts[3])
            break

    if not width or not height:
        return {'x': 0.52, 'y': 0.72, 'z': 0.45}

    best_lum = -1.0
    best_x = width // 2
    best_y = height // 4

    # Decode RLE RGBE scanlines
    for y in range(height):
        if pos + 4 > len(hdr_bytes):
            break
        b0, b1, b2, b3 = hdr_bytes[pos:pos + 4]
        if b0 == 2 and b1 == 2 and ((b2 << 8) | b3) == width:
            pos += 4
            channels = [bytearray(width) for _ in range(4)]
            for ch in range(4):
                x = 0
                while x < width and pos < len(hdr_bytes):
                    cnt = hdr_bytes[pos]
                    pos += 1
                    if cnt > 128:
                        run = cnt - 128
                        val = hdr_bytes[pos]
                        pos += 1
                        channels[ch][x:x + run] = bytes([val]) * run
                        x += run
                    else:
                        channels[ch][x:x + cnt] = hdr_bytes[pos:pos + cnt]
                        pos += cnt
                        x += cnt

            # Only consider upper hemisphere (sky)
            if y < height // 2:
                for x in range(0, width, 2):
                    e = channels[3][x]
                    if e > 0:
                        scale = math.ldexp(1.0, e - 128 - 8)
                        r = channels[0][x] * scale
                        g = channels[1][x] * scale
                        b = channels[2][x] * scale
                        lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
                        if lum > best_lum:
                            best_lum = lum
                            best_x = x
                            best_y = y
        else:
            # Uncompressed fallback
            pos += width * 4

    # Convert equirectangular (u, v) to Three.js Y-up unit direction matching EquirectangularReflectionMapping
    u = (best_x + 0.5) / width
    v = (best_y + 0.5) / height
    phi = (u - 0.5) * 2.0 * math.pi  # azimuth
    theta = v * math.pi              # polar from +Y
    sx = -math.sin(theta) * math.sin(phi)
    sy = math.cos(theta)
    sz = -math.sin(theta) * math.cos(phi)
    # Clamp minimum elevation so sun throws clean stadium truss shadows
    if sy < 0.36:
        sy = 0.42
        norm = math.sqrt(sx * sx + sy * sy + sz * sz)
        sx, sy, sz = sx / norm, sy / norm, sz / norm
    print(f"Extracted HDRI sun direction: ({sx:.3f}, {sy:.3f}, {sz:.3f}) peak_lum={best_lum:.1f}")
    return {'x': round(sx, 4), 'y': round(sy, 4), 'z': round(sz, 4)}


def main():
    # 1. Poly Haven CC0 HDRI Sky (bright crisp partly cloudy puresky)
    hdri_id = 'kloofendal_48d_partly_cloudy_puresky'
    print(f"Fetching Poly Haven HDRI metadata: {hdri_id}...")
    hdri_files = fetch_json(f'https://api.polyhaven.com/files/{hdri_id}')

    for res in ('1k', '2k'):
        url = hdri_files['hdri'][res]['hdr']['url']
        raw = download_bytes(url)
        out = ENV_DIR / f'sky_{res}.hdr'
        out.write_bytes(raw)
        print(f"Saved {out.name}: {len(raw) / 1024:.1f} KB")
        if res == '1k':
            sun_dir = extract_sun_direction_from_hdr(raw)
            (ENV_DIR / 'sun.json').write_text(json.dumps(sun_dir, indent=2))

    # 2. Poly Haven CC0 PBR Textures (Grass, Asphalt, Paving)
    textures = [
        ('coast_land_rocks_01', 'grass', 1024),
        ('asphalt_02', 'asphalt', 1024),
        ('concrete_pavers_02', 'paving', 1024),
    ]
    # Use reliable Poly Haven grass texture 'aerial_grass_rock'
    textures[0] = ('aerial_grass_rock', 'grass', 1024)

    for ph_id, local_name, max_dim in textures:
        print(f"Fetching Poly Haven texture metadata: {ph_id}...")
        files = fetch_json(f'https://api.polyhaven.com/files/{ph_id}')
        diff_url = files['Diffuse']['1k']['jpg']['url']
        nor_url = files['nor_gl']['1k']['jpg']['url']
        save_webp(download_bytes(diff_url), ENV_DIR / f'{local_name}_diff.webp', max_dim=max_dim, quality=80)
        save_webp(download_bytes(nor_url), ENV_DIR / f'{local_name}_nor.webp', max_dim=max_dim, quality=86)


if __name__ == '__main__':
    main()
