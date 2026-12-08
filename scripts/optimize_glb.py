import io
import json
import struct
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW_GLB = ROOT / 'assets/raw/stadium.glb'
OUT_DIR = ROOT / 'public/assets'
OUT_DIR.mkdir(parents=True, exist_ok=True)


def parse_glb(path: Path):
    data = path.read_bytes()
    magic, version, length = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67 and version == 2, "Not a valid glTF 2.0 GLB"

    offset = 12
    gltf = None
    bin_data = b''
    while offset < len(data):
        chunk_len, chunk_type = struct.unpack_from('<II', data, offset)
        chunk_bytes = data[offset + 8:offset + 8 + chunk_len]
        if chunk_type == 0x4E4F534A:  # JSON
            gltf = json.loads(chunk_bytes.decode('utf-8'))
        elif chunk_type == 0x004E4942:  # BIN
            bin_data = chunk_bytes
        offset += 8 + chunk_len

    return gltf, bin_data


def build_glb(gltf: dict, bin_data: bytes) -> bytes:
    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b' ' * json_pad

    bin_pad = (4 - (len(bin_data) % 4)) % 4
    bin_bytes = bin_data + (b'\x00' * bin_pad)

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack('<III', 0x46546C67, 2, total_len)
    json_hdr = struct.pack('<II', len(json_bytes), 0x4E4F534A)
    bin_hdr = struct.pack('<II', len(bin_bytes), 0x004E4942)
    return header + json_hdr + json_bytes + bin_hdr + bin_bytes


def find_normal_image_indices(gltf: dict) -> set[int]:
    textures = gltf.get('textures', [])
    normal_imgs = set()
    for mat in gltf.get('materials', []):
        nt = mat.get('normalTexture')
        if nt and 'index' in nt:
            tex = textures[nt['index']]
            if 'source' in tex:
                normal_imgs.add(tex['source'])
    return normal_imgs


def optimize_glb(max_dim: int, color_q: int, normal_q: int, out_path: Path):
    gltf, bin_data = parse_glb(RAW_GLB)
    normal_imgs = find_normal_image_indices(gltf)

    images = gltf.get('images', [])
    textures = gltf.get('textures', [])
    old_bvs = gltf.get('bufferViews', [])

    # Identify bufferViews belonging to images so we only copy non-image bufferViews as-is
    image_bv_indices = {img['bufferView'] for img in images if 'bufferView' in img}

    new_bvs = []
    new_bin = bytearray()
    bv_remap = {}

    for old_idx, bv in enumerate(old_bvs):
        if old_idx in image_bv_indices:
            continue
        start = bv.get('byteOffset', 0)
        length = bv['byteLength']
        chunk = bin_data[start:start + length]

        # Pad buffer offset to 4 bytes
        pad = (4 - (len(new_bin) % 4)) % 4
        new_bin.extend(b'\x00' * pad)

        new_bv = dict(bv)
        new_bv['byteOffset'] = len(new_bin)
        new_bin.extend(chunk)

        bv_remap[old_idx] = len(new_bvs)
        new_bvs.append(new_bv)

    # Update accessor & sparse bufferView indices
    for acc in gltf.get('accessors', []):
        if 'bufferView' in acc:
            acc['bufferView'] = bv_remap[acc['bufferView']]
        sparse = acc.get('sparse')
        if sparse:
            if 'indices' in sparse and 'bufferView' in sparse['indices']:
                sparse['indices']['bufferView'] = bv_remap[sparse['indices']['bufferView']]
            if 'values' in sparse and 'bufferView' in sparse['values']:
                sparse['values']['bufferView'] = bv_remap[sparse['values']['bufferView']]

    # Re-encode images to WebP
    for i, img_def in enumerate(images):
        old_bv_idx = img_def['bufferView']
        bv = old_bvs[old_bv_idx]
        raw_bytes = bin_data[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]

        im = Image.open(io.BytesIO(raw_bytes))
        w, h = im.size

        # Collapse huge flat/monochrome 4096x4096 palette textures to save VRAM
        if bv['byteLength'] < 5000 and w >= 1024:
            target_w, target_h = 64, 64
        else:
            scale = min(1.0, max_dim / max(w, h))
            target_w = max(4, int(round(w * scale)))
            target_h = max(4, int(round(h * scale)))

        if (target_w, target_h) != (w, h):
            im = im.resize((target_w, target_h), Image.Resampling.LANCZOS)

        if im.mode not in ('RGB', 'RGBA'):
            im = im.convert('RGB')

        quality = normal_q if i in normal_imgs else color_q
        out_buf = io.BytesIO()
        im.save(out_buf, format='WEBP', quality=quality, method=6)
        webp_bytes = out_buf.getvalue()

        pad = (4 - (len(new_bin) % 4)) % 4
        new_bin.extend(b'\x00' * pad)

        new_bv_idx = len(new_bvs)
        new_bvs.append({
            'buffer': 0,
            'byteOffset': len(new_bin),
            'byteLength': len(webp_bytes),
        })
        new_bin.extend(webp_bytes)

        img_def['mimeType'] = 'image/webp'
        img_def['bufferView'] = new_bv_idx
        img_def.pop('uri', None)

    # Register EXT_texture_webp cleanly for standard glTF 2.0 + Three.js GLTFLoader
    for tex in textures:
        if 'source' in tex:
            src_idx = tex['source']
            tex.setdefault('extensions', {})['EXT_texture_webp'] = {'source': src_idx}

    ext_used = set(gltf.get('extensionsUsed', []))
    ext_used.add('EXT_texture_webp')
    gltf['extensionsUsed'] = sorted(ext_used)

    gltf['bufferViews'] = new_bvs
    gltf['buffers'] = [{'byteLength': len(new_bin)}]

    glb_bytes = build_glb(gltf, bytes(new_bin))
    out_path.write_bytes(glb_bytes)
    print(f"Wrote {out_path.name}: {len(glb_bytes) / (1024 * 1024):.2f} MB (max_dim={max_dim})")


if __name__ == '__main__':
    optimize_glb(max_dim=2048, color_q=82, normal_q=88, out_path=OUT_DIR / 'stadium-desktop.glb')
    optimize_glb(max_dim=1024, color_q=76, normal_q=82, out_path=OUT_DIR / 'stadium-mobile.glb')
