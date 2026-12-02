# Giữ Khoá – hộ vệ secret cùng Claude Code

Game 3D trên trình duyệt để luyện cách giữ secret an toàn khi làm việc với Claude Code. Quái Rò Rỉ tràn ra từ cổng phía bắc đảo, mỗi con là một cách làm lộ secret. Người chơi phải chọn đúng kỹ năng (Khiên Deny, Lồng Sandbox, Móc Hook, Biến Môi Trường, Xoay Khoá) để hạ nó.

- Bối cảnh: pháo đài đá trên đảo ven biển, dựng từ asset CC0 của [Poly Haven](https://polyhaven.com/) (xem `assets/polyhaven/CREDITS.md`).
- Chơi solo không cần máy chủ. Chơi team (phòng chung, boss chung, bảng xếp hạng) cần Firebase.
- Trang tĩnh thuần (HTML + ES modules, three.js từ CDN), không cần bước build, deploy thẳng lên GitHub Pages.

## Chạy trên máy

```bash
npx serve -l 5173 .
# mở http://localhost:5173/index.html
```

Mở file trực tiếp (`file://`) sẽ không chạy, vì trình duyệt chặn ES modules và tải GLB từ ổ đĩa.

Tham số URL:
- `?q=high` / `?q=low` / `?q=light`: chọn mức đồ hoạ. **Cao** cho card rời (bóng đổ 4096, bloom, khoảng 4.3 triệu tam giác), **Thấp** khoảng 2.4 triệu, **Nhẹ** cho card tích hợp và điện thoại (cây lưới thấp, không cỏ 3D, bóng 1024, khoảng 0.9 triệu). Mặc định là Nhẹ trên mọi máy; người chơi tự nâng trong mục Đồ hoạ. Nếu đã chọn mức cao hơn mà FPS dưới 40 thì game tự hạ một mức. Nút "Đồ hoạ" trong game xoay vòng 3 mức và ghi nhớ lựa chọn.
- `?debug`: mở `window.__gk` để công cụ chụp ảnh điều khiển game.

## Bật chế độ team (Firebase)

1. Tạo project tại [console.firebase.google.com](https://console.firebase.google.com/), thêm một **Web app**.
2. **Authentication → Sign-in method:** bật **Anonymous**.
3. **Firestore Database:** tạo database (production mode, chọn region gần, ví dụ `asia-southeast1`).
4. Dán config web app vào `firebase-config.js` (thay `export default null`). Config web là thông tin công khai; dữ liệu được bảo vệ bằng rules.
5. Triển khai rules:
   ```bash
   npm i -g firebase-tools
   firebase login
   firebase use --add            # chọn project vừa tạo
   firebase deploy --only firestore:rules
   ```
6. **Authentication → Settings → Authorized domains:** thêm domain bạn sẽ deploy (ví dụ `ten-ban.github.io`).

Không có config hoặc không kết nối được thì game tự chạy solo và lưu nhân vật trong trình duyệt.

Hạn mức gói miễn phí (50k lượt đọc/ngày) đủ cho một lớp khoảng 30 người chơi vài trận: phòng chờ gửi nhịp 5 giây/lần, điểm trận gửi tối đa 2.5 giây/lần.

## Deploy lên GitHub Pages

```bash
git init && git add . && git commit -m "feat: realistic Giu Khoa game"
git branch -M main
git remote add origin https://github.com/<ten-ban>/giu-khoa.git
git push -u origin main
```

Vào **Settings → Pages**, chọn *Deploy from a branch*, branch `main`, thư mục `/ (root)`. File `.nojekyll` đã có sẵn để Pages phục vụ nguyên trạng. Game nằm tại `https://<ten-ban>.github.io/giu-khoa/`.

Tổng asset khoảng 35MB (model nén meshopt + texture WebP), không file nào vượt giới hạn 100MB của GitHub.

## Thay nhân vật placeholder

Hiệp sĩ đã có model thật tạo bằng Tripo (`assets/characters/guardian_knight.glb`); Du hiệp và Pháp sư tạm dùng lính `Soldier.glb` của three.js; quái bay dùng vẹt và cò; các quái còn lại và boss dựng bằng code. Xem [docs/prompts-nhan-vat.md](docs/prompts-nhan-vat.md) để lấy prompt ảnh và quy trình ảnh → 3D → Mixamo. Thả GLB vào `assets/characters/<slot>.glb` là game tự nhận. Kích thước, hướng quay và tên clip chỉnh trong `assets/manifest.json`.

Khi một slot chưa có GLB, console sẽ báo một dòng 404 cho file đó. Đây là cơ chế dò file, không phải lỗi.

## Cập nhật asset Poly Haven

```bash
npm install
npm run fetch-assets   # tải gltf gốc về assets/polyhaven/models (~375MB, không commit)
npm run optimize       # nén thành assets/polyhaven/glb/*.glb (thứ game dùng)
```

Danh sách asset nằm trong `tools/fetch-polyhaven.mjs`, mức giảm lưới từng model nằm trong `tools/optimize.mjs`.

## Cấu trúc

| Đường dẫn | Vai trò |
|---|---|
| `index.html` | Giao diện, CSS, màn hình tải |
| `src/main.js` | Trạng thái, trận đấu, HUD, điều khiển, vòng lặp, dữ liệu team |
| `src/content.js` | Kỹ năng, quái, boss, điểm số (nội dung bài học) |
| `src/world.js` | Đảo, địa hình PBR, biển, pháo đài, cổng, đấu trường, cây cỏ |
| `src/actors.js` | Hộ vệ và quái: GLB + animation, hoặc dựng bằng code |
| `src/assets.js` | Loader và registry nhân vật |
| `src/net.js` | Firebase (Firestore + đăng nhập ẩn danh) |
| `firestore.rules` | Luật bảo vệ dữ liệu |
| `tools/` | Tải/nén asset, gộp clip animation (`merge-clips.mjs`), chụp ảnh kiểm tra (`shot.mjs`, cần Chrome) |
