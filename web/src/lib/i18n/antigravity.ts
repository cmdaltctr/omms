/**
 * Texts added with Antigravity, the fourth host. English message first, then
 * Chinese and Arabic. `settings.ts` merges this table into the Settings table.
 * `{host}` is a host name; product names are not translated.
 */
export const antigravityText = {
  // Hosts with no backfill model of their own (Claude Code, Antigravity).
  "{host} imports use the external API. Complete the external API settings.": [
    "{host} 导入使用外部 API。请完成外部 API 设置。",
    "يستخدم استيراد {host} واجهة API الخارجية. أكمل إعدادات واجهة API الخارجية.",
  ],
  "{host} imports always use the external API.": [
    "{host} 导入始终使用外部 API。",
    "يستخدم استيراد {host} دائماً واجهة API الخارجية.",
  ],
  "{host} backfill always uses the external API. It has no backfill model setting.": [
    "{host} 补录始终使用外部 API，没有补录模型设置。",
    "تستخدم التعبئة اللاحقة في {host} دائماً واجهة API الخارجية. لا يوجد لها إعداد لنموذج التعبئة اللاحقة.",
  ],
  "{host} capture uses the external API.": [
    "{host} 捕获使用外部 API。",
    "يستخدم التقاط {host} واجهة API الخارجية.",
  ],
  "{host} capture is off. Complete the external API settings.": [
    "{host} 捕获已关闭。请完成外部 API 设置。",
    "التقاط {host} متوقف. أكمل إعدادات واجهة API الخارجية.",
  ],
  "These turns retry at the next {host} session start.": [
    "这些对话将在下次启动 {host} 会话时重试。",
    "ستُعاد محاولة هذه الجولات عند بدء جلسة {host} التالية.",
  ],
  "Antigravity data folder": ["Antigravity 数据文件夹", "مجلد بيانات Antigravity"],
  // Memory injection host note.
  "These options apply to OpenCode V2, Pi and Claude Code. Antigravity uses only the session-start option.":
    [
      "这些选项适用于 OpenCode V2、Pi 和 Claude Code。Antigravity 只使用会话开始时的选项。",
      "تنطبق هذه الخيارات على OpenCode V2 وPi وClaude Code. يستخدم Antigravity خيار بدء الجلسة فقط.",
    ],
  // First-run notice on /memory/antigravity.
  "First-run notice": ["首次运行提示", "إشعار التشغيل الأول"],
  "Dismissing…": ["正在关闭…", "جارٍ الإغلاق…"],
} as const;
