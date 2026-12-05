// User guide (button "i" in the top bar): several pages with Next / Back and a
// table of contents. The author line closes every page.
import { useEffect, useState, type ReactNode } from 'react';
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { Modal } from './Modal';
import { APP_NAME, authorLine } from '../config/app';

interface Page {
  title: string;
  body: ReactNode;
}

const K = ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>;

export const HELP_PAGES: Page[] = [
  {
    title: 'Bắt đầu',
    body: (
      <>
        <p>
          {APP_NAME} chuyển video ngang dài thành video dọc ngắn (Shorts, TikTok, Reels) và dựng tiếp như một trình dựng thường: cắt, ghép, chèn ảnh, âm thanh, phụ đề. Mọi thứ chạy trên máy bạn; chỉ các nút có chữ "AI" mới gửi dữ liệu
          (âm thanh, văn bản, vài khung hình) tới ElevenLabs / Google sau khi bạn xác nhận.
        </p>
        <ol>
          <li>
            Tab <b>Video</b> (cột trái): bấm <b>Nhập video</b> hoặc kéo thả file vào cửa sổ.
          </li>
          <li>
            Bấm <b>Chạy phân tích video</b> (nút xanh) khi cần khung dọc tự bám người, ảnh thu nhỏ và điểm chuyển cảnh.
          </li>
          <li>
            <b>Tỉ lệ khung</b> (trên khung xem trước): <b>Gốc</b> (mặc định, giữ tỉ lệ của video), 4:3, 3:4, 16:9, 9:16, Tự do. Chuyển Short trên video ngang đang ở Gốc thì app tự đổi sang 9:16.
          </li>
          <li>Cắt, sắp xếp trên timeline; chỉnh ở cột Thuộc tính bên phải.</li>
          <li>
            <b>Xuất video</b> (góc trên phải) ra MP4 720p / 1080p.
          </li>
        </ol>
        <p>
          <b>Lưu</b> (<K>Ctrl</K>+<K>S</K>) ghi file <code>.timeline.json</code>; app còn tự lưu mỗi 30 giây. <b>Dự án mới</b> bắt đầu phiên trống (hỏi lưu nếu còn thay đổi). <b>Hoàn tác</b> /{' '}
          <b>Làm lại</b>: <K>Ctrl</K>+<K>Z</K> / <K>Ctrl</K>+<K>Y</K>.
        </p>
      </>
    ),
  },
  {
    title: 'Timeline: cắt, kéo, khoảng trống',
    body: (
      <>
        <p>
          Timeline xếp như CapCut: làn <b>Video</b>, <b>Khung</b> (keyframe) và <b>Âm thanh gốc</b> luôn ghim ở dưới cùng; các làn khác xếp phía trên (từ trên xuống: Phụ đề, Đồ họa, Ảnh, Video phủ, Tiếng hiệu ứng,
          Âm thanh thêm). Cuộn timeline thì phần dưới cùng đứng yên.
        </p>
        <p>
          <b>Khóa làn</b>: bấm ổ khóa ở đầu làn. Làn đã khóa không chọn, kéo, cắt, xóa hay thả gì vào được (vẫn phát và xuất bình thường). Bấm lại để mở khóa.
        </p>
        <ul>
          <li>
            <b>Tách</b> (<K>S</K>) tại kim phát; <b>Xóa</b> (<K>Delete</K>); <b>Nhân bản</b> (<K>Ctrl</K>+<K>D</K>); kéo mép đoạn để cắt.
          </li>
          <li>
            <b>Hút dính</b> (mặc định <b>tắt</b>): kéo đoạn video tự do, có thể để khoảng trống (chỗ trống hiện màn đen khi xuất). <b>Bật</b> Hút dính thì các đoạn dồn liền nhau, xóa/cắt tự lấp chỗ trống, kéo
            đoạn = đổi thứ tự.
          </li>
          <li>
            <b>Bắt điểm</b>: khi kéo, mép đoạn tự dính vào mép đoạn khác và kim phát.
          </li>
          <li>
            Chọn nhiều: <K>Ctrl</K>+click, <K>Shift</K>+click, kéo vùng trống, <K>Ctrl</K>+<K>A</K>. <K>Ctrl</K>+click trên làn khác để chọn nhiều làn cùng lúc.
          </li>
          <li>
            Phóng to/thu nhỏ: <K>Ctrl</K> + lăn chuột. Lăn chuột thường để cuộn.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: 'Nhóm (Ctrl+G)',
    body: (
      <>
        <p>Nhóm giữ các mục đi cùng nhau, ví dụ một đoạn video + logo + dòng phụ đề + đoạn nhạc.</p>
        <ol>
          <li>
            Chọn các mục trên nhiều làn: bấm mục đầu, rồi <K>Ctrl</K>+click các mục khác (kể cả ở làn khác).
          </li>
          <li>
            Bấm <b>Nhóm</b> trên thanh timeline hoặc <K>Ctrl</K>+<K>G</K>. Mục trong nhóm có vạch cam ở chân.
          </li>
          <li>Bấm một mục bất kỳ là chọn cả nhóm; kéo là cả nhóm cùng dịch; xóa là xóa cả nhóm.</li>
          <li>
            <b>Bỏ nhóm</b>: <K>Ctrl</K>+<K>Shift</K>+<K>G</K>.
          </li>
        </ol>
        <p className="hint">Khi Hút dính đang bật, đoạn video trong nhóm đổi chỗ theo thứ tự; các mục khác của nhóm dịch theo đúng khoảng đoạn video đã đi.</p>
      </>
    ),
  },
  {
    title: 'Âm thanh',
    body: (
      <>
        <ul>
          <li>
            <b>Âm thanh gốc</b> nằm dưới đoạn hình. <b>Kéo một đoạn âm thanh gốc sang trái/phải</b> để tách tiếng khỏi hình (chỗ cũ thành khoảng lặng); phụ đề đi theo tiếng. Tab <b>Âm thanh</b> (cột phải) có
            ô "Lệch (giây)" và nút <b>Gắn lại với hình</b>.
          </li>
          <li>
            Tab <b>Âm thanh</b> ở cột trái: tải MP3/WAV/M4A/OGG/FLAC. Thả xuống làn <b>Âm thanh gốc</b> để thay nền (tự tắt tiếng gốc) hoặc làn <b>Âm thanh thêm</b> để trộn chung.
          </li>
          <li>Âm lượng, tốc độ (giữ cao độ), fade in/out: chọn đoạn rồi chỉnh ở tab Âm thanh bên phải.</li>
          <li>Biểu tượng loa ở đầu làn: tắt/bật tiếng cả làn.</li>
          <li>
            <b>Hòa âm ở điểm cắt</b> (chọn một đoạn âm thanh gốc, tab Âm thanh bên phải): ở mỗi chỗ cắt, tiếng đoạn trước kéo dài thêm vài mili giây rồi nhỏ dần, đoạn sau to dần. Hết tiếng &quot;bụp&quot; ở chỗ cắt mà không
            lệch khẩu hình. Mặc định 16 ms, nên để 10–20 ms; 0 = tắt. Áp cho cả dự án, ở xem trước và file xuất.
          </li>
          <li>
            <b>Chuẩn hóa âm lượng −14 LUFS</b> và <b>Lọc ồn giọng nói</b> (tab Âm thanh, bản Windows): FFmpeg tạo một bản sao video có âm thanh đã xử lý (hình chép nguyên), lưu trong thư mục dữ liệu của app. Khung xem
            trước và file xuất đều dùng bản sao này, nên nghe trước được kết quả. Hoàn tác (<K>Ctrl</K>+<K>Z</K>) để về âm thanh gốc.
          </li>
        </ul>
      </>
    ),
  },
  {
    title: 'Hạ nhạc khi có giọng, tiếng hiệu ứng',
    body: (
      <>
        <p>
          <b>Hạ nhạc khi có giọng</b>: nhạc thả vào làn Âm thanh thêm tự nhỏ đi khi trong video có người nói, hết nói thì to lại. Đường màu vàng trên đoạn nhạc cho thấy nhạc đang ở mức nào. Chọn đoạn nhạc, tab Âm thanh bên
          phải: bật / tắt cho từng đoạn, chỉnh <b>Mức hạ</b> (mặc định −12 dB), <b>Ngưỡng giọng</b>, <b>Thời gian xuống</b> / <b>lên</b> và <b>Giữ hạ qua khoảng nghỉ ngắn hơn</b> (khoảng nghỉ ngắn hơn mức này thì nhạc không to lên). Lời thuyết minh tải
          lên làn Âm thanh thêm: đánh dấu <b>Đây là giọng đọc</b> để nhạc cũng nhỏ đi khi nó phát.
        </p>
        <p>
          <b>Tiếng hiệu ứng</b> (tab Âm thanh, cột trái): 10 loại tiếng (whoosh, swoosh lên / xuống, pop, click, tick, gõ phím, ding, tiền, lấp lánh) do app tự tạo, dùng tự do không lo bản quyền. Bấm ▶ để nghe, mũi tên
          để đổi biến thể, kéo xuống làn <b>Tiếng hiệu ứng</b> hoặc bấm + để thêm ở kim phát. Trên timeline: kéo để dời, kéo mép để cắt, <K>Ctrl</K>+<K>G</K> để nhóm. Chọn một tiếng để đổi loại, biến thể, độ dài, độ sáng
          (trầm / cao), âm lượng. Cùng thông số luôn ra cùng một tiếng, nên xem trước và file xuất nghe như nhau.
        </p>
        <p>
          <b>Tự gắn tiếng hiệu ứng</b> (mặc định tắt): bật lên thì mỗi đồ họa thêm vào có sẵn tiếng lúc hiện ra (và lúc ẩn đi với một số mẫu), khớp với hoạt ảnh của mẫu. <b>Gắn tiếng cho mọi đồ họa</b> gắn cho các đồ họa
          đang có, một lần Hoàn tác bỏ hết. Tiếng gắn với đồ họa đi theo khi kéo, cắt đồ họa và bị xóa cùng đồ họa; muốn giữ riêng thì bấm <b>Tách khỏi đồ họa</b>. <b>Bộ tiếng</b> đổi kiểu tiếng (Chuẩn, Pop + whoosh, Tin
          tức mạnh, Nhẹ nhàng); bộ phong cách Đen – Vàng, Đỏ tin tức, Trắng – Xanh y tế có bộ tiếng riêng và gợi ý bật khi áp dụng.
        </p>
        <p>
          <b>Tiếng của bạn</b>: nhập file .wav / .mp3 / .m4a (tối đa 30 giây, 20 MB). File được giữ trong app trên máy này; dự án chỉ ghi tên và mã nhận dạng. Mở dự án ở máy khác thiếu file thì app báo, tiếng đó im khi
          xem và khi xuất cho tới khi nhập lại đúng file.
        </p>
      </>
    ),
  },
  {
    title: 'Ảnh: lớp phủ và ảnh giữa video',
    body: (
      <>
        <ul>
          <li>
            Tab <b>Ảnh</b> ở cột trái: tải PNG/JPG/WebP/GIF/SVG.
          </li>
          <li>
            <b>Lớp phủ</b> (logo, hình minh họa đè lên video): thả vào làn <b>Ảnh</b> hoặc bấm <b>+</b>. Làn Ảnh có nhiều lớp; lớp trên nằm đè lớp dưới. Kéo ảnh lên/xuống để đổi lớp, kéo trên khung xem trước để
            đặt vị trí và cỡ.
          </li>
          <li>
            <b>Ảnh giữa video</b> (ảnh chiếm cả khung như một đoạn): thả ảnh vào làn <b>Video</b>, hoặc bấm nút phim ở dòng ảnh trong thư viện. Ảnh chèn vào chỗ kim phát; kéo mép để đổi thời lượng; tab Video bên phải
            chọn "Vừa khung + nền mờ" hoặc "Lấp đầy khung".
          </li>
        </ul>
      </>
    ),
  },
  {
    title: 'Video phủ: quay màn hình, B-roll',
    body: (
      <>
        <p>Video phủ nằm trên hình chính, dưới ảnh và phụ đề. Dùng cho bản quay màn hình, cảnh minh họa (B-roll), video người nói ở góc.</p>
        <ul>
          <li>
            Tab <b>Video</b> ở cột trái → mục <b>Video phụ</b> → <b>Thêm video phụ</b> (MP4, MOV, WebM). Kéo xuống làn <b>Video phủ</b> hoặc bấm <b>+</b> để đặt tại kim phát. Làn có nhiều lớp; lớp trên nằm đè lớp dưới.
          </li>
          <li>
            Kéo khung trên màn xem trước để di chuyển, kéo góc để đổi cỡ. Các nút nhanh: <b>Vừa khung</b>, <b>Ra giữa</b>, <b>Nửa trên</b>, <b>Góc dưới phải</b>.
          </li>
          <li>
            <b>Keyframe</b> (tạo chuyển động): đặt kim phát → <b>Thêm keyframe</b> → dời kim phát sang thời điểm khác → đổi vị trí / cỡ / xoay / độ đậm. App tự nội suy giữa hai keyframe; chọn kiểu chuyển động{' '}
            <b>Mượt</b>, <b>Đều</b>, <b>Chậm → nhanh</b>, <b>Nhanh → chậm</b>. Nút mũi tên nhảy giữa các keyframe; <b>Xóa hết</b> giữ vị trí đang thấy.
          </li>
          <li>
            <b>Hiệu ứng vào / ra</b>: chọn Trượt từ dưới lên / trên xuống / phải sang / trái sang, Phóng to dần, Hiện dần và thời lượng, rồi bấm <b>Áp hiệu ứng vào</b> hoặc <b>Áp hiệu ứng ra</b>. Hiệu ứng chỉ là
            keyframe ở đầu / cuối đoạn nên chỉnh tiếp được; cắt mép đoạn xong thì áp lại.
          </li>
          <li>
            <b>Khung &amp; kiểu</b>: Không khung, <b>Cửa sổ macOS</b> (tối / sáng, có tiêu đề) hoặc <b>Điện thoại</b>; bo góc, viền (chọn màu), bóng đổ.
          </li>
          <li>
            <b>Nghiêng 3D</b>: nghiêng trái / phải, ngả trước / sau tối đa 45°, có nút nhanh <b>Quay sang trái</b>, <b>Quay sang phải</b>, <b>Ngả ra sau</b>.
          </li>
          <li>
            <b>Âm thanh &amp; tốc độ</b>: âm lượng riêng 0–200% (trộn với âm thanh gốc và nhạc), tốc độ 0,25–4×.
          </li>
        </ul>
        <p className="hint">
          Màn xem trước và file xuất vẽ video phủ cùng một cách, nên vị trí, khung, bóng khớp nhau. Video phủ HEVC trên bản Windows được hỏi tạo bản proxy H.264 như video chính.
        </p>
      </>
    ),
  },
  {
    title: 'Đồ họa: chữ động, tiêu đề, từ khóa',
    body: (
      <>
        <p>Làn <b>Đồ họa</b> nằm trên mọi lớp khác. Mỗi mục là một khối chữ, thẻ, số liệu hay hiệu ứng có hoạt ảnh. Mục được dựng bằng HTML và chỉnh được từng chi tiết.</p>
        <ul>
          <li>
            Cột trái → tab <b>Đồ họa</b>: thư viện <b>34 mẫu, 55 mục</b> (mẫu và kiểu có sẵn), chia nhóm Chữ & tiêu đề, Thẻ & danh sách, Số liệu, Mạng xã hội, Sơ đồ & quy trình, Khung & hiệu ứng, Bố cục. Mỗi mục có
            ảnh thu nhỏ vẽ bằng chính đồ họa đó. Bấm để thêm tại kim phát, hoặc kéo xuống làn Đồ họa.
          </li>
          <li>
            Ô <b>Tìm mẫu</b>: gõ có dấu hay không dấu đều được, ví dụ "bieu do", "chat", "gia".
          </li>
          <li>
            Mẫu <b>Chữ</b> có 8 kiểu có sẵn: Hộp vàng, Serif nhấn, Tiêu đề pop, Gõ chữ, Gạch ngang vẽ dần, Đếm số, Karaoke, Gradient phát sáng.
          </li>
          <li>
            Làn có nhiều hàng: hàng trên đè hàng dưới. Kéo để dời, kéo mép để đổi thời lượng, <K>S</K> để tách, <K>Ctrl</K>+<K>G</K> để nhóm với video, hoàn tác bằng <K>Ctrl</K>+<K>Z</K> như các làn khác.
          </li>
          <li>
            Cột Thuộc tính → tab <b>Đồ họa</b>: <b>Nội dung</b> (chữ, thanh định dạng: đậm, nghiêng, hộp đánh dấu, gạch, chữ to, màu, font cho đoạn được bôi đen), <b>Font</b>, <b>Hiệu ứng</b> (viền, bóng, phát
            sáng, gradient, hộp nền), <b>Vị trí</b>, <b>Hoạt ảnh chữ</b> (từng từ hoặc từng ký tự: mờ → nét, trượt lên, bật, gõ chữ, quét đánh dấu, gạch ngang, đếm số, karaoke) và <b>Vào / nhấn / ra</b>. Các mẫu
            khác có nhóm riêng (danh sách, số, biểu tượng…) và nhóm <b>Màu & font</b>, <b>Video nền khi hiện</b>.
          </li>
          <li>Bấm một kiểu có sẵn ở đầu tab để đổi nhanh cả bộ hiệu ứng; chữ và vị trí đang có được giữ.</li>
          <li>Bấm đúp vào mục trên làn để sửa chữ ngay.</li>
          <li>
            <b>Tránh mặt</b>: thêm đồ họa tại kim phát thì app nhận diện mặt người trên khung đang xem. Nếu đồ họa che mặt, app dời nó lên hoặc xuống chỗ gần nhất không che (tránh cả dải phụ đề nếu còn chỗ) và báo
            "Đã dời…". <K>Ctrl</K>+<K>Z</K> một lần để đặt lại. Nút <b>Tránh mặt</b> trong nhóm <b>Vị trí</b> làm lại việc này: đưa kim phát tới đoạn người nói ở chỗ khác rồi bấm. Cần máy có
            WebGL (card đồ họa); máy không có thì app báo rõ và không dời.
          </li>
        </ul>
        <p className="hint">
          Bản Windows xuất lớp đồ họa đúng như xem trước (đã so từng điểm ảnh). Đoạn có đồ họa xuất chậm hơn, khoảng một nửa tốc độ bình thường. <b>Bản web chỉ xem trước được</b>: video xuất trên web không có lớp đồ
          họa và bố cục, hộp Xuất video báo rõ số mục bị thiếu.
        </p>
      </>
    ),
  },
  {
    title: 'Bộ phong cách và bố cục khung hình',
    body: (
      <>
        <p>
          Đầu tab <b>Đồ họa</b> (cột trái) là <b>Bộ phong cách</b>, 7 bộ và <b>Mặc định</b>:
        </p>
        <ul>
          <li><b>Đen – Vàng</b>: thẻ tối, màu nhấn vàng, chữ trắng đậm; phụ đề Đánh dấu vàng.</li>
          <li><b>Kem – Cam Serif</b>: nền kem, thẻ trắng, cam + xanh bạc hà, tiêu đề có chân nghiêng; phụ đề Serif nhấn.</li>
          <li><b>Trắng – Xanh y tế</b>: thẻ trắng, xanh dương + xanh ngọc; phụ đề Chữ đuổi ô xanh. Hợp nội dung bệnh viện, tư vấn sức khỏe.</li>
          <li><b>Hồng pastel</b>: hồng phấn + tím oải hương, bo tròn; phụ đề Karaoke hồng. Hợp mẹ và bé, làm đẹp.</li>
          <li><b>Neon tím</b>: nền tím than, xanh lơ + hồng sen, chữ kiểu công nghệ; phụ đề Chữ đuổi ô hồng. Hợp công nghệ, mẹo app.</li>
          <li><b>Xanh lá tươi</b>: xanh lá non + vàng nắng; phụ đề Đánh dấu xanh. Hợp dinh dưỡng, lối sống khỏe.</li>
          <li><b>Đỏ tin tức</b>: đỏ + trắng + vàng, tiêu đề cao gọn, góc vuông; phụ đề Cổ điển hộp đỏ (xuất được cả trên web). Hợp tin nhanh, cảnh báo.</li>
        </ul>
        <ul>
          <li>
            Bấm một bộ thì mọi thứ đổi theo cùng lúc: màu, font, độ bo, bóng của mọi đồ họa; kiểu, màu và font phụ đề; chuyển cảnh của bộ (mờ → nét, hòa tan, phóng to…) ở các điểm cắt chưa có chuyển cảnh. Chuyển cảnh bạn tự đặt được giữ.
          </li>
          <li>
            <K>Ctrl</K>+<K>Z</K> <b>một lần</b> là về đúng như trước khi đổi bộ.
          </li>
          <li>
            Trong cột Thuộc tính, trường màu / font có nhãn "(theo bộ phong cách)" sẽ đổi khi đổi bộ. Tự chọn màu thì mục đó giữ màu riêng; bấm <b>Theo bộ</b> để quay về màu của bộ.
          </li>
          <li>Khi đang dùng một bộ, nhóm <b>Gợi ý cho bộ …</b> hiện đầu thư viện với các mẫu hợp phong cách đó.</li>
          <li>
            Dự án có phong cách học từ video mẫu (trang "AI học phong cách") thì có thêm bộ <b>Học: &lt;tên&gt;</b> đứng đầu danh sách, với màu, font, kiểu phụ đề và mẫu hay dùng của video mẫu.
          </li>
        </ul>
        <p>
          <b>Bố cục</b> thay đổi cả khung video, không chỉ đặt chữ lên trên. Bố cục nằm trong nhóm <b>Bố cục</b> của thư viện:
        </p>
        <ul>
          <li>
            <b>Làm mờ + tối video nền</b>: video mờ và tối đi trong lúc thẻ hiện. Nhiều mẫu thẻ (Thẻ tính năng, Checklist, Thẻ trích dẫn, Khung điện thoại…) tự bật hiệu ứng này. Chỉnh hoặc tắt ở nhóm <b>Video nền khi hiện</b>.
          </li>
          <li>
            <b>Chia đôi</b>: người nói thu vào thẻ bo góc ở nửa dưới (hoặc trên). Đặt thêm một đồ họa (ví dụ biểu đồ) vào nửa còn lại.
          </li>
          <li>
            <b>Nền toàn màn hình</b>: gradient, lưới hoặc hạt bay che hết video. Dùng cho đoạn chỉ có chữ, số liệu. Chữ đồ họa trên nền sáng tự đổi sang màu tối.
          </li>
          <li>
            <b>Phóng to theo từ nhấn</b>: video zoom vào lúc nói các từ đã nhấn trong phụ đề (Cột Thuộc tính → Phụ đề → Bấm từ để nhấn mạnh).
          </li>
        </ul>
        <p className="hint">Bố cục xem trước và xuất giống nhau trên bản Windows. Bản web chỉ xem trước được bố cục.</p>
      </>
    ),
  },
  {
    title: 'Font và phụ đề kiểu mới',
    body: (
      <>
        <p>
          App có sẵn <b>25 font</b> đã kiểm tra đủ dấu tiếng Việt (không chân, tiêu đề, có chân, viết tay). Ô chọn font hiện câu mẫu tiếng Việt bằng chính font đó.
        </p>
        <ul>
          <li>
            <b>Nhập font</b>: mở ô chọn font, nút <b>Nhập font (.ttf, .otf, .woff2)…</b> nằm ngay đầu danh sách. Hoặc vào cột trái → tab <b>Đồ họa</b> → <b>Font của tôi</b> để xem, nhập, xóa font đã nhập. Font nhập
            được giữ trên máy này, không nằm trong file dự án. Mở dự án trên máy khác thì app báo tên font cần nhập lại; trong lúc thiếu, chữ dùng tạm Be Vietnam Pro.
          </li>
          <li>
            Cột Thuộc tính → tab <b>Phụ đề</b> → <b>Kiểu phụ đề</b>: <b>Cổ điển</b> (như trước), <b>Đánh dấu vàng</b> (từng từ bật lên khi được nói, từ nhấn nằm trong hộp màu), <b>Serif nhấn</b> (dòng thứ hai chữ có chân nghiêng, hiện từ mờ
            → nét), <b>Karaoke</b> (từ đang nói đổi màu), <b>Chữ đuổi</b> (nói đến đâu chữ hiện đến đó, ô màu chạy theo từ đang nói). Chọn màu nhấn và font.
          </li>
          <li>
            <b>Nhấn từ</b>: chọn một dòng phụ đề, rồi bấm vào từ trong mục <b>Bấm từ để nhấn mạnh</b>. Bấm lại để bỏ.
          </li>
          <li>Karaoke và Chữ đuổi lấy thời điểm từng từ từ bản chép lời; dòng sửa tay hoặc nhập từ .srt thì thời gian chia đều theo độ dài từ.</li>
          <li>Dòng phụ đề hơi dài tự thu chữ (tối đa 25 %) cho vừa một dòng; dài hơn thì xuống dòng đều, không để một chữ đứng riêng.</li>
        </ul>
        <p className="hint">Các kiểu mới do lớp đồ họa vẽ: bản Windows xuất đúng như xem trước; bản web xuất phụ đề theo kiểu Cổ điển.</p>
      </>
    ),
  },
  {
    title: 'Cột Thuộc tính (tab Video / Âm thanh / Video phủ / Ảnh / Đồ họa / Phụ đề)',
    body: (
      <>
        <p>Tab tự chuyển theo mục bạn chọn; bạn vẫn bấm sang tab khác được.</p>
        <ul>
          <li>
            <b>Video</b> → <b>Cơ bản</b>: Tỷ lệ (thu phóng 100–400%), Vị trí X/Y, nút căn trái/giữa/phải/trên/dưới, Lật ngang. <b>Khung hình</b>: Theo chủ thể / Giữa khung / Thủ công / Vừa khung + nền mờ.{' '}
            <b>Tốc độ</b> 0,25–4×. <b>Điều chỉnh màu</b>: độ sáng, tương phản, độ bão hòa. Mỗi nhóm có nút đặt lại.
          </li>
          <li>
            <b>Âm thanh</b>: âm lượng 0–200%, tắt tiếng, độ lệch tiếng so với hình, fade.
          </li>
          <li>
            <b>Video phủ</b>: vị trí, cỡ, keyframe, hiệu ứng vào / ra, khung, bo góc, viền, bóng, nghiêng 3D, âm lượng (xem trang "Video phủ").
          </li>
          <li>
            <b>Ảnh</b>: vị trí, cỡ, độ đậm, lớp của ảnh phủ.
          </li>
          <li>
            <b>Đồ họa</b>: chữ, font, hiệu ứng, vị trí, hoạt ảnh của mục trên làn Đồ họa (xem trang "Đồ họa").
          </li>
          <li>
            <b>Phụ đề</b>: sửa chữ, thời gian; kiểu phụ đề (Cổ điển, Đánh dấu vàng, Serif nhấn, Karaoke, Chữ đuổi) và từ nhấn; kiểu chữ (cỡ, vị trí, màu, viền, nền mờ); nhập/xuất .srt.
          </li>
        </ul>
        <p className="hint">Chọn nhiều đoạn thì thay đổi áp cho cả nhóm đang chọn.</p>
      </>
    ),
  },
  {
    title: 'Phụ đề',
    body: (
      <>
        <ul>
          <li>
            <b>Tạo phụ đề tự động AI</b> (thanh trên): chép lời phần đã dựng bằng ElevenLabs (hoặc Gemini), tự chia dòng ≤ 2 hàng.
          </li>
          <li>
            Sửa dòng: bấm đúp vào dòng trên làn Phụ đề. Thêm dòng: dấu <b>+</b> đầu làn. Kéo dòng / kéo mép để chỉnh thời gian.
          </li>
          <li>Phụ đề tự đi theo lời nói khi bạn tách, xóa, cắt, kéo, đổi tốc độ đoạn video hay kéo lệch âm thanh.</li>
          <li>
            <b>Chỉnh trên khung xem trước</b>: bấm vào phụ đề để chọn, kéo để dời (tự hút về giữa khung), kéo góc khung để đổi cỡ chữ. Vị trí và cỡ áp cho mọi dòng phụ đề.
          </li>
          <li>"Gắn phụ đề vào hình khi xuất" bật sẵn (TikTok không nhận file .srt riêng).</li>
        </ul>
      </>
    ),
  },
  {
    title: 'AI short video (Chuyển Short)',
    body: (
      <>
        <p>
          Tab <b>AI short video</b> ở cột trái (các tab tự xuống hàng khi cột hẹp):
        </p>
        <ul>
          <li>
            <b>Chuyển Short bằng AI</b>: chọn thời lượng mục tiêu, số phương án; AI chọn đoạn hay nhất, bấm phương án khác để nạp. <b>Tùy chọn AI</b>: Video không lời (không gửi ElevenLabs), Cho phép đảo thứ
            tự, Phân tích sâu (bấm nút "i" cạnh tùy chọn để xem giải thích).
          </li>
          <li>
            <b>Chuyển Short thủ công</b>: chạy offline, có seed để lặp lại kết quả.
          </li>
        </ul>
        <p>
          <b>Đổi độ rộng cột</b>: kéo đường ranh giữa cột trái / khung xem trước / cột phải (và giữa khung xem trước với timeline). Bấm đúp vào đường ranh để về cỡ mặc định. App nhớ cỡ cho lần sau.
        </p>
      </>
    ),
  },
  {
    title: 'AI edit Video (duyệt rồi cắt video có thoại)',
    body: (
      <>
        <p>
          Tab <b>AI edit Video</b> ở cột trái:
        </p>
        <p>
          <b>Cách làm</b>: mặc định <b>Có duyệt (2 bước)</b>; chọn <b>Cắt luôn, không duyệt</b> nếu muốn AI cắt ngay như bản cũ.
        </p>
        <ul>
          <li>
            <b>Bước 1: Chép lời + AI đề xuất</b>: chép lời (ElevenLabs, giữ nguyên từ đệm), Gemini đọc bản chép lời và luật tự động đề xuất chỗ cắt: khoảng lặng dài, tiếng đệm à/ừ/ừm, lặp từ, nói vấp, câu nói lại
            (giữ lần nói sau cùng), lời hậu trường. App tìm thêm <b>tiếng nói không có chữ</b> (thường là ừm, ờ mà bản chép lời bỏ sót) theo mức âm thanh. Kết quả là <b>Kịch bản duyệt</b>; timeline chưa bị cắt.
          </li>
          <li>
            <b>Kịch bản duyệt</b>: lời giữ lại theo từng câu, chia theo đoạn <code>[ĐOẠN … | Nguồn: phút:giây - phút:giây]</code>. Chỗ AI đề xuất cắt nhỏ nằm ngay trong câu dạng <code>[-ừm-]</code>,{' '}
            <code>[-…0,8s-]</code> (khoảng lặng); khối lớn (nói lại, hậu trường) là <code>[CẮT BỎ …]</code>; <code>{'{ừm? 0,3s}'}</code> là tiếng nói không có chữ. Sửa trực tiếp:
            <ul>
              <li>bỏ dấu <code>[-</code> <code>-]</code> (giữ chữ bên trong) để giữ chỗ AI định cắt;</li>
              <li>xóa chữ để cắt thêm (kể cả "à", "thì" sát chữ khác); xóa <code>{'{ừm? …}'}</code> để cắt tiếng đó;</li>
              <li>sửa chữ (không xóa) chỉ sửa phụ đề;</li>
              <li>
                đổi <code>[CẮT BỎ</code> thành <code>[GIỮ</code> để lấy lại cả khối; sửa mốc <b>Nguồn</b> để nới / thu một đoạn.
              </li>
            </ul>
            <b>Tải .txt</b> để sửa ở chỗ khác rồi <b>Mở .txt…</b> lại; bản đang sửa lưu cùng dự án. <b>Khôi phục bản AI đề xuất</b> bỏ mọi chỗ đã sửa.
          </li>
          <li>
            <b>Rà từ đệm còn sót</b>: liệt kê từ đệm (ừm, ờ…; "à, ạ, thì" ghi là "có thể là từ đệm", không tích sẵn) và tiếng nói không có chữ còn trong lời giữ lại. Bấm <b>Nghe</b> để nghe thử, tích chỗ
            muốn cắt. Trước khi cắt (nút trong Kịch bản duyệt): app đánh dấu <code>[-…-]</code> trong bản duyệt. Sau khi cắt (nút dưới tab): app cắt ngay trên timeline. Độ dài tối thiểu của tiếng nói không có chữ
            mặc định 0,15 giây, đổi trong ô "dài từ … giây" rồi bấm <b>Tìm lại</b> (hoặc ở Tùy chọn tối ưu).
          </li>
          <li>
            <b>Bước 2: Duyệt và cắt</b>: app đọc kịch bản đã duyệt, căn theo mốc thời gian của từng từ, dời điểm cắt vào chỗ lặng nhất, cắt, làm mượt điểm cắt, tạo lại phụ đề theo lời giữ lại và áp phong cách đã
            học (nếu có). Hộp xác nhận cho biết số chỗ cắt, số giây bớt, chỗ giữ lại / cắt thêm / sửa chữ. <b>Một lần Hoàn tác (Ctrl+Z)</b> đưa video về đúng trước Bước 2. Sửa tiếp rồi bấm Bước 2 lần nữa thì lần cắt
            mới thay lần trước.
          </li>
          <li>
            <b>Phụ đề SRT</b> chỉ là đầu ra, không dùng để cắt. Nút <b>Xuất .srt</b> (cột phải, tab Phụ đề) hỏi một trong hai loại, ghi rõ trong tên file: <b>SRT sau cắt (giờ video đã dựng, để đăng)</b> khớp video
            xuất ra; <b>SRT bản duyệt (giờ video gốc)</b> tính theo giờ của video quay chưa cắt (Kịch bản duyệt cũng có nút xuất loại này trước khi cắt). <b>Nhập .srt</b> trên timeline đã cắt hỏi file tính giờ
            theo video gốc hay video đã dựng; giờ gốc thì từng dòng được dời tới chỗ câu đó nằm trên timeline.
          </li>
          <li>
            <b>Cắt luôn, không duyệt</b>: chạy một lần, cắt ngay như trên mà không qua Kịch bản duyệt. Bảng <b>Nhật ký tối ưu</b> liệt kê từng chỗ đã cắt; bấm một dòng để nhảy tới.
          </li>
          <li>
            <b>Làm mượt điểm cắt</b>: <b>Morph cut</b> đo chuyển động giữa hai khung hai bên điểm cắt rồi uốn và hòa trộn trong ~0,24 giây để người nói trượt mượt về vị trí mới (không giật); <b>Hòa trộn nhanh</b>;{' '}
            <b>Đổi cỡ khung xen kẽ</b> 100 % ↔ 112 %. Bấm "Áp dụng cho … điểm cắt" để đổi cho mọi điểm cắt đang có.
          </li>
          <li>
            <b>Tóm tắt kịch bản cắt</b>: kịch bản dạng văn bản của bản dựng (đoạn giữ lại kèm mốc nguồn, chỗ cắt nhỏ, khối đã cắt bỏ, lời nói). Bấm <b>Sửa nội dung</b>, sửa rồi <b>Cập nhật</b>: app hỏi có áp dụng
            vào video không; đồng ý thì cắt lại cảnh và tạo lại phụ đề. Xóa dòng lời để cắt câu đó, đổi <code>[CẮT BỎ</code> thành <code>[GIỮ</code> để lấy lại cả khối, xóa dòng <code>- Cắt …</code> để giữ lại chỗ
            đó, sửa chữ (không xóa) chỉ sửa phụ đề.
          </li>
          <li>
            <b>Phụ đề sau cắt</b>: toàn bộ phụ đề dạng SRT. Xóa cả khối để cắt câu đó khỏi video, xóa vài từ để cắt các từ đó, sửa chữ hoặc thời gian chỉ đổi phụ đề.
          </li>
          <li>
            <b>AI đạo diễn đồ họa</b>: xem trang "AI đạo diễn đồ họa và kế hoạch đồ họa".
          </li>
        </ul>
        <p className="hint">Mọi thao tác Hoàn tác được (Ctrl+Z). Chuyển cảnh, zoom, rung của từng đoạn chỉnh ở cột Thuộc tính → tab Video → "Chuyển cảnh & hiệu ứng".</p>
      </>
    ),
  },
  {
    title: 'AI học phong cách',
    body: (
      <>
        <p>
          Mục <b>AI học phong cách</b> nằm trong tab <b>AI short video</b> và <b>AI edit Video</b> (cột trái). Bấm <b>Học từ video mẫu…</b> để học "công thức dựng" của một video mẫu:
        </p>
        <ol>
          <li>Dán link YouTube (bản Windows tự tải về thư mục tạm bằng công cụ yt-dlp, lần đầu hỏi tải công cụ), hoặc chọn file video trên máy.</li>
          <li>
            App đo: độ dài mỗi cảnh, 3 giây hook đầu, kiểu phụ đề, zoom/rung, chuyển cảnh, B-roll, nhạc nền, tiếng hiệu ứng. Có key Gemini thì AI xem 16 khung hình để đọc kiểu phụ đề, hook và{' '}
            <b>bộ phong cách đồ họa</b>.
          </li>
          <li>Xem bảng tóm tắt tiếng Việt, đặt tên rồi <b>Lưu công thức (.style.json)</b>. Nút <b>Mở công thức đã lưu…</b> mở lại file (đọc được cả file của bản cũ).</li>
        </ol>
        <p>
          Phong cách vừa học (hoặc vừa mở) thành phong cách của dự án. Tích các mục muốn dùng (zoom, chuyển cảnh, rung, kiểu phụ đề, B-roll, nhạc): khi bấm <b>Chuyển Short bằng AI</b>, <b>Chuyển Short thủ công</b>{' '}
          hoặc <b>Tối ưu video có thoại bằng AI</b>, app tự áp các mục đó lên video vừa dựng (cùng một bước Hoàn tác). <b>Áp dụng ngay vào video đang dựng</b> để áp lên các đoạn đang có. App không cắt theo nhịp của video
          mẫu, vì mỗi video lời nói khác nhau.
        </p>
        <p>
          <b>Bộ phong cách học được</b> (cần AI đọc khung hình để có đủ):
        </p>
        <ul>
          <li>Bảng màu: app gom cụm màu trên các khung có đồ họa, rồi chọn màu nền, thẻ, chữ trên thẻ, màu nhấn. Màu AI gọi tên được thay bằng đúng mã màu đo được.</li>
          <li>Font tiêu đề và chữ thường: font gần nhất trong 25 font của app (đủ dấu tiếng Việt). Kiểu phụ đề gần nhất (Cổ điển, Đánh dấu, Serif, Karaoke, Chữ đuổi).</li>
          <li>Mẫu đồ họa hay dùng, bố cục hay dùng (nền mờ, chia đôi, toàn màn hình), mật độ đồ họa mỗi phút, có tiếng hiệu ứng hay không, và bộ có sẵn gần nhất.</li>
          <li>
            <b>Áp dụng bộ phong cách</b>: đổi màu, font của mọi đồ họa, kiểu phụ đề, chuyển cảnh ở điểm cắt theo bộ (như chọn một bộ ở tab Đồ họa; bộ hiện tên "Học: …"). Video mẫu có tiếng hiệu ứng thì bật luôn "Tự gắn
            tiếng hiệu ứng".
          </li>
          <li>
            <b>Áp dụng + AI đạo diễn đồ họa</b>: áp bộ rồi để AI đặt đồ họa theo mẫu hay dùng và mật độ của video mẫu. <K>Ctrl</K>+<K>Z</K> một lần bỏ cả hai.
          </li>
        </ul>
        <p>
          Tải YouTube lỗi: app hiện lý do bằng tiếng Việt kèm <b>Chi tiết lỗi</b> và nút <b>Cập nhật yt-dlp rồi thử lại</b>. Video bị YouTube chặn tải tự động (yêu cầu đăng nhập, xác minh không phải robot) thì
          tải về máy rồi bấm "Chọn file video trên máy".
        </p>
        <p className="hint">Chỉ lưu số liệu, mã màu, tên mẫu và mô tả; không chép hình, chữ hay tiếng. Video tải về bị xóa ngay sau khi phân tích. Chỉ phân tích video bạn được phép dùng.</p>
      </>
    ),
  },
  {
    title: 'AI đạo diễn đồ họa và kế hoạch đồ họa',
    body: (
      <>
        <p>
          <b>AI đạo diễn đồ họa</b> (tab <b>AI edit Video</b>): AI đọc lời nói của phần đã dựng rồi đặt tiêu đề, thẻ ý chính, số liệu, danh sách, phóng to theo từ nhấn và tiếng hiệu ứng, theo bộ phong cách.
        </p>
        <ol>
          <li>
            Chọn <b>Mật độ</b>: Ít (3 đồ họa/phút), Vừa (6), Dày (10, như video người nói dùng đồ họa dày).
          </li>
          <li>Chọn bộ phong cách (giữ bộ đang dùng, hoặc đổi sang bộ khác, kể cả bộ "Học: …").</li>
          <li>
            Bấm <b>Tạo bản nháp đồ họa bằng AI</b>. Chưa có lời nói (bản chép lời hoặc phụ đề) thì app đề nghị tạo phụ đề trước.
          </li>
        </ol>
        <ul>
          <li>
            App kiểm tra lại từng mục AI đưa ra: mẫu và kiểu có thật, chữ đủ ngắn, thời gian nằm trong video, không quá dày, không chồng quá số lớp, không che mặt. Mục không hợp lệ bị bỏ hoặc chỉnh lại; thông báo liệt kê
            từng mục.
          </li>
          <li>
            Đồ họa AI đặt có thể sửa như đồ họa thường. Chạy lại chỉ thay đồ họa do AI đặt; đồ họa bạn tự thêm giữ nguyên. <b>Bỏ bản nháp AI</b> xóa mọi đồ họa AI và tiếng của chúng.
          </li>
          <li>
            <K>Ctrl</K>+<K>Z</K> một lần bỏ cả bản nháp (đồ họa, tiếng hiệu ứng, từ nhấn, đổi bộ phong cách).
          </li>
        </ul>
        <p>
          <b>Kế hoạch đồ họa (.graphics.json)</b>: nút <b>Xuất kế hoạch đồ họa</b> / <b>Nhập kế hoạch đồ họa</b> ở tab Đồ họa và dưới AI đạo diễn đồ họa. File liệt kê từng đồ họa (mẫu, thời điểm theo giây hoặc theo số thứ tự từ, chữ,
          vị trí, tiếng). Bạn có thể nhờ Claude (chat) viết kế hoạch theo định dạng trong <code>docs/timeline-schema.md</code> rồi nhập vào. Khi nhập, app hỏi <b>Thay toàn bộ</b> hay <b>Thêm vào</b>, và kiểm tra lại
          như với AI.
        </p>
        <p className="hint">Gửi đi: chữ của lời nói kèm mốc thời gian, danh sách mẫu, bộ phong cách. Không gửi hình hay âm thanh. Bản web xem trước được đồ họa; xuất video có đồ họa cần bản Windows.</p>
      </>
    ),
  },
  {
    title: 'Xuất video và phím tắt',
    body: (
      <>
        <p>
          <b>Xuất video</b>: chọn 720p / 1080p / theo vùng cắt, mức chất lượng, nơi lưu. Khoảng trống trên làn video xuất ra màn đen; ảnh, phụ đề, âm thanh thêm vẫn hiện. Lớp đồ họa và phụ đề kiểu mới chỉ
          xuất được ở bản Windows.
        </p>
        <p>
          <b>Khung hình/giây</b>: video gốc trên 30 khung/giây (50, 60) mặc định xuất một nửa (25, 30). Như vậy đủ mượt cho TikTok, Reels, Shorts và xuất nhanh gần gấp đôi. Chọn <b>Theo video gốc</b> nếu cần
          chuyển động mượt như gốc (tối đa 60).
        </p>
        <p>
          Bản Windows có thêm hai lựa chọn âm thanh (cần FFmpeg, chạy sau khi ghi xong hình): <b>Chuẩn hóa âm lượng −14 LUFS</b> (độ to chuẩn của YouTube, TikTok) và <b>Lọc ồn giọng nói</b> (giảm tiếng quạt, điều hòa, xì
          đều). Khi chuẩn hóa, đỉnh tiếng được giữ không quá −1 dBTP (không vỡ tiếng khi nền tảng nén lại). Xuất xong, thông báo ghi độ to trước / sau và đỉnh.
        </p>
        <p>
          Xuất xong, app hiện hộp thoại <b>Về màn hình dựng</b> (bản Windows có thêm <b>Mở thư mục chứa file</b>). Tắt hộp thoại này trong <b>Cài đặt</b> nếu không cần.
        </p>
        <table className="help-keys">
          <tbody>
            <tr><td><K>Space</K></td><td>Phát / dừng</td></tr>
            <tr><td><K>←</K> <K>→</K></td><td>Lùi / tiến 1 khung (<K>Shift</K>: 10 khung)</td></tr>
            <tr><td><K>S</K></td><td>Tách tại kim phát</td></tr>
            <tr><td><K>Delete</K></td><td>Xóa mục đang chọn</td></tr>
            <tr><td><K>Ctrl</K>+<K>D</K></td><td>Nhân bản</td></tr>
            <tr><td><K>Ctrl</K>+<K>G</K> / <K>Ctrl</K>+<K>Shift</K>+<K>G</K></td><td>Nhóm / Bỏ nhóm</td></tr>
            <tr><td><K>Ctrl</K>+<K>A</K></td><td>Chọn tất cả trong làn</td></tr>
            <tr><td><K>Ctrl</K>+<K>Z</K> / <K>Ctrl</K>+<K>Y</K></td><td>Hoàn tác / Làm lại</td></tr>
            <tr><td><K>Ctrl</K>+<K>S</K></td><td>Lưu dự án</td></tr>
            <tr><td><K>Esc</K></td><td>Bỏ chọn / đóng hộp thoại</td></tr>
          </tbody>
        </table>
      </>
    ),
  },
  {
    title: 'Bản Windows: công cụ, proxy, cập nhật',
    body: (
      <>
        <ul>
          <li>
            <b>Bản cài đặt</b> (Setup) cài cho tài khoản Windows đang dùng, không cần quyền admin, có sẵn <b>FFmpeg</b>, <b>ffprobe</b>, <b>yt-dlp</b>. <b>Bản portable lite</b> không kèm công cụ: chép{' '}
            <code>ffmpeg.exe</code>, <code>ffprobe.exe</code> vào thư mục công cụ hoặc đặt trong PATH.
          </li>
          <li>
            <b>Cài đặt</b> → <b>Công cụ</b>: phiên bản, nơi lấy (đi kèm / thư mục dữ liệu của app / PATH), giấy phép và nguồn từng công cụ. <b>Kiểm tra bản mới yt-dlp</b>, <b>Cập nhật yt-dlp</b>,{' '}
            <b>Mở thư mục công cụ</b>. yt-dlp cũng tự kiểm tra bản mới tối đa mỗi tuần một lần.
          </li>
          <li>
            <b>Video HEVC</b> (quay bằng iPhone, điện thoại Android) không mở được thì app hỏi <b>Tạo bản proxy</b>: FFmpeg làm một bản H.264 để xem, dựng và xuất. File gốc giữ nguyên; bản proxy được dùng lại khi mở
            lại dự án. Cột trái ghi "đang dùng bản proxy H.264".
          </li>
          <li>
            <b>Tải YouTube</b> (AI học phong cách): yt-dlp tải hình và tiếng rồi FFmpeg ghép lại thành một file.
          </li>
          <li>
            <b>Cập nhật app</b>: khi mở, app kiểm tra bản mới trên GitHub Releases; có bản mới thì thanh trên hiện nút "Có bản …". Bản cài đặt: Cài đặt → <b>Tải bản mới</b> → <b>Cài đặt và khởi động lại</b>{' '}
            (hoặc tự cài khi đóng app). Bản portable chỉ báo có bản mới và <b>Mở trang tải</b>.
          </li>
          <li>Gỡ cài đặt không xóa cài đặt, API key, bản proxy và yt-dlp đã cập nhật (nằm trong thư mục dữ liệu của app).</li>
        </ul>
      </>
    ),
  },
  {
    title: 'Cài đặt API và dữ liệu',
    body: (
      <>
        <ul>
          <li>
            <b>Cài đặt</b> → nhập API key Gemini (bắt buộc cho các nút AI) và ElevenLabs (chép lời chính xác) → <b>Kiểm tra kết nối</b>. Key chỉ lưu trên máy (bản Windows mã hóa).
          </li>
          <li>Google quá tải (HTTP 503) thì app tự thử lại rồi chuyển sang model dự phòng.</li>
          <li>Lần đầu gửi dữ liệu tới mỗi nhà cung cấp, app hỏi xác nhận và ghi rõ gửi gì, bao nhiêu.</li>
          <li>Video gốc không rời khỏi máy (trừ khi bật Phân tích sâu: gửi bản 360p).</li>
        </ul>
      </>
    ),
  },
];

export function HelpButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="help-btn" onClick={() => setOpen(true)} title="Hướng dẫn sử dụng" aria-label="Hướng dẫn sử dụng" data-testid="help-open">
        i
      </button>
      {open && <HelpDialog onClose={() => setOpen(false)} />}
    </>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const n = HELP_PAGES.length;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setI((x) => Math.min(n - 1, x + 1));
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [n]);
  const p = HELP_PAGES[i];
  return (
    <Modal
      title={
        <span className="row">
          <BookOpen size={18} color="var(--accent)" /> Hướng dẫn sử dụng
        </span>
      }
      onClose={onClose}
      width={760}
      testId="help-dialog"
      footer={
        <>
          <span className="author-line grow" data-testid="help-author">
            {APP_NAME} · {authorLine()}
          </span>
          <span className="muted small" data-testid="help-page">
            Trang {i + 1}/{n}
          </span>
          <button className="btn" disabled={i === 0} onClick={() => setI(i - 1)} data-testid="help-prev">
            <ChevronLeft size={14} /> Trước
          </button>
          {i < n - 1 ? (
            <button className="btn primary" onClick={() => setI(i + 1)} data-testid="help-next">
              Tiếp <ChevronRight size={14} />
            </button>
          ) : (
            <button className="btn primary" onClick={onClose}>
              Xong
            </button>
          )}
        </>
      }
    >
      <div className="help-layout">
        <nav className="help-toc">
          {HELP_PAGES.map((pg, k) => (
            <button key={k} className={k === i ? 'on' : ''} onClick={() => setI(k)}>
              {k + 1}. {pg.title}
            </button>
          ))}
        </nav>
        <article className="help-body info-body" data-testid="help-body">
          <h3 className="help-title">{p.title}</h3>
          {p.body}
        </article>
      </div>
    </Modal>
  );
}
