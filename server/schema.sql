-- 알림 받을 핸드폰과 알림 시간표 (약 이름은 저장하지 않는다)
CREATE TABLE IF NOT EXISTS subs (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  slots TEXT NOT NULL,
  tz TEXT NOT NULL,
  updated INTEGER NOT NULL
);
