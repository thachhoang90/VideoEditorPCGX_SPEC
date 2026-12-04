# Kiểm tra font tiếng Việt (2.4 giai đoạn B)

Sinh bởi `node scripts/fonts-catalog.mjs`. Mỗi font ứng viên (Google Fonts qua Fontsource) được mở bằng fontkit. Với từng kiểu chữ app đóng gói (độ đậm, nghiêng), script gộp hai tập ký tự `latin` + `vietnamese` rồi kiểm tra đủ **201 ký tự**: mọi chữ cái tiếng Việt thường và hoa (ă â đ ê ô ơ ư và 5 dấu thanh), chữ số, dấu câu thường gặp. Thiếu một ký tự ở một kiểu là loại cả font.

Kết quả: **25/27 font đạt**, tổng file đóng gói 1992 KB.

| Font | Nhóm | Kiểu đóng gói | Giấy phép | Gói | Kết quả |
|---|---|---|---|---|---|
| Be Vietnam Pro | Không chân | 400, 500, 600, 700, 800, 900, 400 nghiêng, 700 nghiêng | OFL-1.1 | `@fontsource/be-vietnam-pro@5.3.0` | Đạt |
| Inter | Không chân | 100 900, 100 900 nghiêng | OFL-1.1 | `@fontsource-variable/inter@5.3.0` | Đạt |
| Roboto | Không chân | 100 900, 100 900 nghiêng | OFL-1.1 | `@fontsource-variable/roboto@5.3.0` | Đạt |
| Montserrat | Không chân | 100 900, 100 900 nghiêng | OFL-1.1 | `@fontsource-variable/montserrat@5.3.0` | Đạt |
| Nunito | Không chân | 200 1000, 200 1000 nghiêng | OFL-1.1 | `@fontsource-variable/nunito@5.3.0` | Đạt |
| Lexend | Không chân | 100 900 | OFL-1.1 | `@fontsource-variable/lexend@5.3.0` | Đạt |
| Josefin Sans | Không chân | 100 700, 100 700 nghiêng | OFL-1.1 | `@fontsource-variable/josefin-sans@5.3.0` | Đạt |
| Quicksand | Không chân | 300 700 | OFL-1.1 | `@fontsource-variable/quicksand@5.3.0` | Đạt |
| Anton | Tiêu đề | 400 | OFL-1.1 | `@fontsource/anton@5.3.0` | Đạt |
| Oswald | Tiêu đề | 200 700 | OFL-1.1 | `@fontsource-variable/oswald@5.3.0` | Đạt |
| Bungee | Tiêu đề | 400 | OFL-1.1 | `@fontsource/bungee@5.3.0` | Đạt |
| Lobster | Tiêu đề | 400 | OFL-1.1 | `@fontsource/lobster@5.3.0` | Đạt |
| Paytone One | Tiêu đề | 400 | OFL-1.1 | `@fontsource/paytone-one@5.3.0` | Đạt |
| Chakra Petch | Tiêu đề | 400, 700, 700 nghiêng | OFL-1.1 | `@fontsource/chakra-petch@5.3.0` | Đạt |
| Bebas Neue | Tiêu đề | — | OFL-1.1 | `@fontsource/bebas-neue@5.3.0` | **Loại**: không có bộ ký tự tiếng Việt |
| Playfair Display | Có chân | 400 900, 400 900 nghiêng | OFL-1.1 | `@fontsource-variable/playfair-display@5.3.0` | Đạt |
| Lora | Có chân | 400 700, 400 700 nghiêng | OFL-1.1 | `@fontsource-variable/lora@5.3.0` | Đạt |
| Merriweather | Có chân | 300 900, 300 900 nghiêng | OFL-1.1 | `@fontsource-variable/merriweather@5.3.0` | Đạt |
| Cormorant Garamond | Có chân | 500, 700, 500 nghiêng, 700 nghiêng | OFL-1.1 | `@fontsource/cormorant-garamond@5.3.0` | Đạt |
| EB Garamond | Có chân | 400 800, 400 800 nghiêng | OFL-1.1 | `@fontsource-variable/eb-garamond@5.3.0` | Đạt |
| Dancing Script | Viết tay | 400 700 | OFL-1.1 | `@fontsource-variable/dancing-script@5.3.0` | Đạt |
| Pacifico | Viết tay | 400 | OFL-1.1 | `@fontsource/pacifico@5.3.0` | Đạt |
| Patrick Hand | Viết tay | 400 | OFL-1.1 | `@fontsource/patrick-hand@5.3.0` | Đạt |
| Charm | Viết tay | 400, 700 | OFL-1.1 | `@fontsource/charm@5.3.0` | Đạt |
| Itim | Viết tay | 400 | OFL-1.1 | `@fontsource/itim@5.3.0` | Đạt |
| Caveat | Viết tay | — | OFL-1.1 | `@fontsource-variable/caveat@5.3.0` | **Loại**: không có bộ ký tự tiếng Việt |
| Great Vibes | Viết tay | 400 | OFL-1.1 | `@fontsource/great-vibes@5.3.0` | Đạt |
