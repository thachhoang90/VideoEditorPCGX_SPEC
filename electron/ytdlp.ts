// Pure helpers of the yt-dlp download (2.3.8), kept apart from main.ts so the
// unit tests can check them without Electron.

/** yt-dlp versions are dates (2025.11.12); --js-runtimes exists since 2025.11. */
export function supportsJsRuntimes(version: string): boolean {
  const m = /^(\d{4})\.(\d{1,2})\.(\d{1,2})/.exec(version);
  if (!m) return false;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) >= 20251112;
}

/** A Vietnamese explanation of a yt-dlp failure (from its log). */
export function explainYtdlp(log: string): string {
  const l = log;
  if (/confirm you.?re not a bot|not a robot/i.test(l)) return 'YouTube yêu cầu xác minh "không phải robot" với mạng này (hay gặp khi dùng VPN, mạng công ty hoặc tải nhiều lần liền). Thử lại sau ít phút, đổi mạng, hoặc tải video về máy rồi bấm "Chọn file trên máy".';
  if (/confirm your age|age.restricted|inappropriate for some users/i.test(l)) return 'Video giới hạn độ tuổi: YouTube yêu cầu đăng nhập nên không tải tự động được. Hãy tải video về máy rồi chọn file.';
  if (/private video|members.only|join this channel/i.test(l)) return 'Video riêng tư hoặc chỉ dành cho hội viên kênh: không tải được.';
  if (/video unavailable|has been removed|not available in your country|blocked it in your country/i.test(l)) return 'Video không còn trên YouTube hoặc bị chặn ở khu vực của bạn.';
  if (/is live|live event|premieres in/i.test(l)) return 'Đây là buổi phát trực tiếp / công chiếu chưa kết thúc: chưa tải được.';
  if (/requested format is not available|no video formats found|only images are available/i.test(l)) return 'YouTube không cho tải định dạng phù hợp với video này (thường do yt-dlp đã cũ hoặc thiếu trình chạy JavaScript).';
  if (/HTTP Error 403|Forbidden/i.test(l)) return 'YouTube từ chối tải (HTTP 403). yt-dlp có thể đã cũ: bấm "Cập nhật yt-dlp rồi thử lại".';
  if (/javascript runtime|js runtime|n challenge|nsig|signature extraction failed|deno/i.test(l)) return 'yt-dlp cần trình chạy JavaScript để giải mã YouTube nhưng không chạy được. Bấm "Cập nhật yt-dlp rồi thử lại"; nếu vẫn lỗi, cài Deno (deno.com) rồi mở lại app.';
  if (/getaddrinfo|name or service not known|timed out|timeout|connection (refused|reset)|unable to download (webpage|api)|network is unreachable|ssl/i.test(l)) return 'Không kết nối được tới YouTube (mạng, tường lửa hoặc proxy chặn). Kiểm tra mạng rồi thử lại.';
  if (/not a valid win32|ENOENT|EACCES|access is denied|operation not permitted|virus/i.test(l)) return 'Không chạy được yt-dlp (có thể phần mềm diệt virus đã chặn hoặc file bị hỏng). Bấm "Cập nhật yt-dlp rồi thử lại" để tải lại công cụ.';
  if (/no space left|disk full/i.test(l)) return 'Ổ đĩa đầy: không còn chỗ lưu video tạm.';
  return 'yt-dlp báo lỗi khi tải video.';
}

export function logTail(text: string, n = 25): string {
  return text
    .split(/\r?\n/)
    .map((x) => x.trimEnd())
    .filter((x) => x && !/^\[download\]\s+[\d.]+%/.test(x))
    .slice(-n)
    .join('\n');
}

