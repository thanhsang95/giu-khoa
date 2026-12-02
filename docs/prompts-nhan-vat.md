# Prompt ảnh nhân vật và quy trình ảnh → GLB

Game đang dùng placeholder: lính `Soldier.glb` cho hộ vệ, vẹt và cò cho hai loại quái bay, còn lại là hình dựng bằng code. Khi bạn thả GLB đúng tên slot vào `assets/characters/`, game tự dùng model đó, tự co giãn theo chiều cao trong `assets/manifest.json` và tự nhận animation theo tên clip.

## Quy tắc chung cho ảnh

Ảnh dùng để dựng 3D nên khác ảnh minh hoạ thông thường:

- Một nhân vật, **toàn thân, nhìn thẳng chính diện**, không cắt chân hay đầu.
- Người: **A-pose** (tay xuôi chếch 45°). Quái bốn chân hoặc nhiều chân: tư thế đứng trung tính, chân dang rõ, không chồng lên nhau.
- **Nền trắng trơn**, ánh sáng studio đều, **không đổ bóng**, không hiệu ứng khói/lửa/hạt bay quanh nhân vật (hiệu ứng do game làm).
- Không vũ khí dính liền tay. Nếu có, để vũ khí đeo sau lưng hoặc bên hông.
- Cùng một phong cách cho cả bộ: **photorealistic dark fantasy, PBR materials**, gam màu đá xám, gỗ sẫm, kim loại cũ, khớp với pháo đài đá ven biển.

Hậu tố dùng chung, gắn vào cuối mỗi prompt:

```
full body, front view, centered, A-pose, neutral expression, photorealistic dark fantasy game character, PBR materials, realistic proportions, plain white background, even soft studio lighting, no shadows, no text, no watermark, high detail, 4k
```

Với quái không phải người, thay `A-pose` bằng `neutral standing pose, all limbs clearly separated`.

Nếu công cụ 3D nhận nhiều góc (Tripo multiview), generate thêm ảnh **back view** và **side view** với cùng prompt, chỉ đổi `front view`.

## Hộ vệ (người chơi chọn ở màn tạo nhân vật)

Màu giáp người chơi chọn được nhuộm thêm lên model (`tint` trong manifest), nên áo giáp nên có **màu trung tính** (xám, bạc, nâu nhạt) để nhuộm đẹp.

| Slot | Prompt |
|---|---|
| `guardian_knight` (Hiệp sĩ) | `A medieval coastal fortress guard knight, open-face steel helmet with a short crest, weathered plate and chainmail armor in neutral grey, light surcoat in off-white linen, leather belt with a brass key ring, round shield strapped on the back, sturdy boots` |
| `guardian_ranger` (Du hiệp) | `A hooded ranger guardian of a seaside keep, deep hood and short cloak in undyed grey wool, fitted leather jerkin over a linen shirt, bracers, quiver and short bow on the back, brass key amulet, worn travel boots` |
| `guardian_mage` (Pháp sư) | `A wise key-keeper mage, tall pointed wide-brimmed hat in faded grey felt, long layered robe in neutral grey with brass key embroidery on the hem, leather satchel, wooden staff strapped on the back, calm face` |

## Quái Rò Rỉ (8 loại)

Mỗi con là ẩn dụ cho một cách làm lộ secret, nên hình dáng nên gợi được hành vi của nó.

| Slot | Tên | Prompt |
|---|---|---|
| `mon_reader` | Kẻ Đọc Trộm | `A gaunt hunched goblin-like thief creature in a tattered dark purple hooded cloak, long thin fingers clutching an unrolled parchment scroll, large glowing amber eyes, sneaky posture, bare feet` |
| `mon_shell` | Rắn Shell | `A large black serpent with faint glowing green line patterns along its scales like terminal text, raised head, coiled body lying flat on the ground, realistic snake anatomy` |
| `mon_crow` | Quạ Gửi Ngoài | `A huge black raven with wings spread wide, carrying a sealed glowing envelope in its beak, glossy realistic feathers, menacing eyes` (chụp **dang cánh**, nhìn chéo từ trên) |
| `mon_paste` | Bóng Dán Khoá | `A pale translucent wraith ghost in flowing torn robes, holding an old brass key in one outstretched hand, hollow glowing blue eyes, lower body fading into mist` |
| `mon_hard` | Nhện Hardcode | `A giant rust-brown spider with engraved rune-like characters on its carapace, eight thick hairy legs spread symmetrically, multiple small glowing red eyes, realistic arachnid anatomy` |
| `mon_commit` | Bọ Commit | `A large armored beetle with a bronze-tinted carapace, carrying a small wooden crate with a wax seal on its back, six sturdy legs, heavy mandibles` |
| `mon_leak` | Ma Lộ Khoá | `A tall spectral ghost wrapped in rusted iron chains with a broken padlock hanging from its chest, pale red translucent glow, torn shroud, hollow face` |
| `mon_moth` | Mọt Transcript | `A giant dusty brown moth with wings spread wide, wing patterns resembling faded handwritten text, fuzzy body, feathery antennae, scraps of paper stuck to its legs` (chụp **dang cánh**) |

## Boss

| Slot | Tên | Prompt |
|---|---|---|
| `boss_dragon` | Rồng Rò Rỉ | `A massive dark crimson dragon standing on four legs, wings folded, cracked scales leaking glowing orange molten fluid from the cracks, curved black horns, heavy tail on the ground, realistic reptile anatomy` (đổi hậu tố thành `three-quarter front view, neutral standing pose`) |

## Đã có

- `guardian_knight` (Hiệp sĩ): tạo bằng Tripo text-to-model (HD v3.1, PBR, ~30k mặt), rig chuẩn Mixamo, retarget 3 preset `idle`, `walk`, `run`. Chưa có `cast`/`hit`/`death`; game tự xử lý khi thiếu (hiệu ứng phép, ngã nghiêng).
- `mon_reader` (Kẻ Đọc Trộm): Tripo text-to-model (HD v3.1, PBR, ~14.5k tam giác), model tĩnh, game tự nhún/lao bằng code. Model đứng nghiêng sẵn nên `rotY: 0`.
- `mon_shell` (Rắn Shell): Tripo text-to-model (HD v3.1, PBR, ~14.6k tam giác), model tĩnh, `rotY: -1.5708`.
- `mon_crow` (Quạ Gửi Ngoài): Tripo text-to-model (HD v3.1, PBR, ~14.6k tam giác), model tĩnh dang cánh, `rotY: -1.5708`, `fit: "max"`.

## Làm bằng Tripo (đã kiểm chứng với Hiệp sĩ)

1. Text-to-model (hoặc image-to-model từ ảnh bạn tạo) → xem ảnh preview, đúng T/A-pose mới rig.
2. Rig: topology `biped` (người), `quadruped` (rồng, bọ), `avian` (quạ, mọt), spec `mixamo` cho người.
3. Retarget preset: `preset:biped:idle`, `preset:biped:walk`, `preset:biped:run` (thêm `slash` làm cast, `hit_to_body_01` làm hit nếu còn credit). Gói free chỉ chạy **1 task cùng lúc**.
4. Tải model đã rig và các clip, gộp:
   ```
   node tools/merge-clips.mjs rigged.glb assets/characters/<slot>.glb idle=idle.glb walk=walk.glb run=run.glb
   npx gltf-transform optimize assets/characters/<slot>.glb assets/characters/<slot>.glb --compress meshopt --texture-compress webp --texture-size 1024 --simplify false
   ```
5. Model Tripo nhìn về trục **+X**, game nhìn về **+Z**: đặt `"rotY": -1.5708` cho slot trong `assets/manifest.json`.

## Từ ảnh sang GLB (công cụ khác)

1. **Ảnh → 3D:** Tripo (image-to-model hoặc multiview-to-model) hoặc Meshy. Chọn texture PBR, khoảng **20–30k tam giác** cho quái nhỏ, 50k cho boss. Bật quad remesh nếu có.
2. **Rig và animation**
   - Hộ vệ (người): tải FBX lên [Mixamo](https://www.mixamo.com/), auto-rig, rồi lấy các animation *In Place*: `Idle`, `Walking`, `Running`, `Standing 1H Magic Attack` (đặt tên `Cast`), `Hit Reaction` (`Hit`), `Dying` (`Death`). Hoặc dùng tính năng auto-rig + animation của Tripo.
   - Quái: Tripo auto-rig cho dạng người/bốn chân. Quái không rig được vẫn dùng tốt: game tự cho nó trôi, bay, nhún bằng code.
3. **Gộp clip vào một GLB:** mở Blender, import model và các animation, đổi tên action theo bảng trên, export glTF Binary (`.glb`). Game tìm clip theo **từ khoá** (`idle`, `walk`, `run`, `cast`, `hit`, `death`, `attack`, `move`/`fly`), không phân biệt hoa thường, nên `Armature|mixamo.com|Idle` vẫn nhận được.
4. **Đặt tên đúng slot và nén:**
   ```
   assets/characters/guardian_knight.glb
   npx gltf-transform optimize assets/characters/guardian_knight.glb assets/characters/guardian_knight.glb --compress meshopt --texture-compress webp --texture-size 1024
   ```
5. **Chỉnh nếu lệch:** model quay lưng thì sửa `rotY` (3.14159) trong `assets/manifest.json`; to hoặc nhỏ quá thì sửa `height`. Không cần sửa code.
