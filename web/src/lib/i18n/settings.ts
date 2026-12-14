import { antigravityText } from "./antigravity";
import { importFlowText } from "./import-flow";
import { importResultText } from "./import-result";
import { importStatusText } from "./import-status";
import { useI18n } from "./index";
import { openrouterSettingText } from "./openrouter";
import { reasoningLevelText } from "./reasoning-level";
import { settingsCatalogueText } from "./settings-catalogue";
import { skillText } from "./skills";
import { skillBulkText } from "./skills-bulk";
import { spaceSettingText } from "./spaces";

const text = {
  ...skillText,
  ...skillBulkText,
  ...openrouterSettingText,
  ...reasoningLevelText,
  ...spaceSettingText,
  ...settingsCatalogueText,
  ...importStatusText,
  ...importFlowText,
  ...importResultText,
  ...antigravityText,
  Sections: ["分区", "الأقسام"],
  "Import chat history": ["导入聊天记录", "استيراد سجل المحادثات"],
  "Memory limits": ["记忆限制", "حدود الذاكرة"],
  "Resolve missing project folders": ["解析缺失的项目文件夹", "حل مجلدات المشاريع المفقودة"],
  "Project memories": ["项目记忆", "ذاكرة المشروع"],
  "User profile": ["用户画像", "الملف الشخصي للمستخدم"],
  "(preferences, patterns, and workflows)": [
    "（偏好、模式和工作流程）",
    "(التفضيلات والأنماط وسير العمل)",
  ],
  "All hosts": ["所有宿主", "جميع المضيفين"],
  "Selected hosts": ["已选宿主", "المضيفون المحددون"],
  "Choose at least one output.": ["请至少选择一项输出。", "اختر مخرجاً واحداً على الأقل."],
  "Choose at least one host.": ["请至少选择一个宿主。", "اختر مضيفاً واحداً على الأقل."],
  "Re-analyse handled history": ["重新分析已处理的记录", "إعادة تحليل السجل المعالج"],
  "Re-analysis applies to the selected outputs. Each profile prompt can be forcibly re-analysed once. Findings merge into the existing profile.":
    [
      "重新分析适用于所选输出。每条画像提示只能强制重新分析一次。结果合并到现有画像中。",
      "تنطبق إعادة التحليل على المخرجات المحددة. يمكن إعادة تحليل كل مطالبة للملف الشخصي بالقوة مرة واحدة. تُدمج النتائج في الملف الحالي.",
    ],
  "Preview the current selection before starting an import.": [
    "开始导入前，请预览当前选择。",
    "عاين الاختيار الحالي قبل بدء الاستيراد.",
  ],
  "This import makes model calls. Continue?": [
    "此次导入会调用模型。是否继续？",
    "سيجري هذا الاستيراد اتصالات بالنموذج. هل تريد المتابعة؟",
  ],
  "Conversations populate project facts. User prompts populate personal preferences, recurring patterns, and workflow steps.":
    [
      "对话生成项目事实。用户提示生成个人偏好、重复模式和工作流程步骤。",
      "تضيف المحادثات حقائق المشروع. وتضيف مطالبات المستخدم التفضيلات الشخصية والأنماط المتكررة وخطوات سير العمل.",
    ],
  "Profile identity in Settings": ["设置中的画像身份", "هوية الملف الشخصي في الإعدادات"],
  "Hosts keep their existing user identities. All hosts does not merge profiles with different identities.":
    [
      "各宿主保留现有用户身份。选择所有宿主不会合并不同身份的画像。",
      "يحتفظ المضيفون بهويات المستخدم الحالية. اختيار جميع المضيفين لا يدمج ملفات الهويات المختلفة.",
    ],
  "Pi session reader is unavailable. Fix the reader or deselect Pi.": [
    "Pi 会话读取器不可用。请修复读取器或取消选择 Pi。",
    "قارئ جلسات Pi غير متاح. أصلح القارئ أو ألغِ تحديد Pi.",
  ],
  "Import results": ["导入结果", "نتائج الاستيراد"],
  "Import successful 🎉": ["导入成功", "تم الاستيراد بنجاح"],
  "Import failed": ["导入失败", "فشل الاستيراد"],
  "Import cancelled": ["导入已取消", "تم إلغاء الاستيراد"],
  "The import finished while you were away.": [
    "导入在你离开时已结束。",
    "انتهى الاستيراد أثناء غيابك.",
  ],
  "Could not reload the settings. Reload the page.": [
    "无法重新加载设置。请刷新页面。",
    "تعذر إعادة تحميل الإعدادات. أعد تحميل الصفحة.",
  ],
  OK: ["确定", "حسناً"],
  Dismiss: ["关闭", "إغلاق"],
  "Show handled sessions": ["显示已处理的会话", "إظهار الجلسات المعالجة"],
  Handled: ["已处理", "تمت معالجتها"],
  "Handled sessions hidden": ["已隐藏的已处理会话", "الجلسات المعالجة المخفية"],
  "Some memory units failed. Completed work is saved. A new preview and import retries only the failed units.":
    [
      "部分记忆单元失败。已完成的工作已保存。重新预览并导入只会重试失败的单元。",
      "فشلت بعض وحدات الذاكرة. العمل المكتمل محفوظ. المعاينة والاستيراد الجديدان يعيدان محاولة الوحدات الفاشلة فقط.",
    ],
  "Profile learning failed. Completed memory work is saved.": [
    "画像学习失败。已完成的记忆处理已保存。",
    "فشل تعلّم الملف الشخصي. عمل الذاكرة المكتمل محفوظ.",
  ],
  "Import preparation failed.": ["导入准备失败。", "فشل تحضير الاستيراد."],
  "Refresh the preview and retry.": ["请刷新预览后重试。", "حدّث المعاينة ثم أعد المحاولة."],
  "The session list is out of date. Refresh the list and try again.": [
    "会话列表已过期。请刷新列表后重试。",
    "قائمة الجلسات قديمة. حدّث القائمة ثم أعد المحاولة.",
  ],
  "The history source changed. Choose it again.": [
    "历史记录来源已更改。请重新选择。",
    "تغيّر مصدر السجل. اختره مجدداً.",
  ],
  "The history source is no longer valid. Choose it again.": [
    "历史记录来源已失效。请重新选择。",
    "لم يعد مصدر السجل صالحاً. اختره مجدداً.",
  ],
  "A Pi import is already running": ["已有 Pi 导入正在运行", "استيراد Pi قيد التشغيل بالفعل"],
  "An OpenCode import is already running": [
    "已有 OpenCode 导入正在运行",
    "استيراد OpenCode قيد التشغيل بالفعل",
  ],
  "A Claude Code import is already running": [
    "已有 Claude Code 导入正在运行",
    "استيراد Claude Code قيد التشغيل بالفعل",
  ],
  "Combined counts": ["合计数量", "الأعداد المجمعة"],
  "Current host": ["当前宿主", "المضيف الحالي"],
  "Memory extraction": ["提取记忆", "استخراج الذاكرة"],
  "Memory units": ["记忆单元", "وحدات الذاكرة"],
  "Pending memory units": ["待处理记忆单元", "وحدات الذاكرة المعلقة"],
  "Imported memory units": ["已导入记忆单元", "وحدات الذاكرة المستوردة"],
  "Already handled memory units": ["已处理记忆单元", "وحدات الذاكرة المعالجة سابقاً"],
  "Skipped memory units": ["已跳过记忆单元", "وحدات الذاكرة المتخطاة"],
  "Failed memory units": ["失败的记忆单元", "وحدات الذاكرة التي فشلت"],
  "Held-back turns": ["暂缓处理的轮次", "الرسائل المؤجلة"],
  "Untimed turns": ["无时间戳的轮次", "الرسائل بلا طابع زمني"],
  "Load errors": ["加载错误", "أخطاء التحميل"],
  "Already handled profile prompts": ["已处理画像提示", "مطالبات الملف الشخصي المعالجة سابقاً"],
  "Profile prompts": ["画像提示", "مطالبات الملف الشخصي"],
  "Profile batches": ["画像批次", "دفعات الملف الشخصي"],
  "Estimated profile analysis calls": [
    "预计画像分析调用次数",
    "اتصالات تحليل الملف الشخصي المقدّرة",
  ],
  "Waiting prompts inside OMMS": ["OMMS 内等待处理的提示", "المطالبات المنتظرة داخل OMMS"],
  "No work to process": ["没有待处理工作", "لا يوجد عمل للمعالجة"],
  queued: ["排队中", "في الانتظار"],
  preparing: ["准备中", "جارٍ التحضير"],
  "not-run": ["未运行", "لم يُشغّل"],
  "Automatic profile cleanup": ["自动整理画像", "التنظيف التلقائي للملف الشخصي"],
  "After a learning pass, OMMS merges duplicate profile items and removes vague ones by itself, in the background. Each run makes about one model call for every 100 items and takes several minutes on a large profile. Undo last automatic cleanup on the Profile page puts the changes back.":
    [
      "学习完成后，OMMS 会在后台自动合并重复的画像条目，并删除含糊的条目。每次运行大约每 100 个条目调用一次模型，在大型画像上需要几分钟。在“用户画像”页面选择“撤销上次自动整理”可恢复这些更改。",
      "بعد كل جولة تعلّم، يدمج OMMS عناصر الملف الشخصي المكررة ويحذف العناصر الغامضة تلقائياً في الخلفية. تجري كل عملية نحو اتصال واحد بالنموذج لكل 100 عنصر وتستغرق عدة دقائق على الملف الكبير. يعيد خيار «تراجع عن آخر تنظيف تلقائي» في صفحة الملف الشخصي التغييرات.",
    ],
  "Clean up the profile automatically": ["自动整理画像", "تنظيف الملف الشخصي تلقائياً"],
  "Run every this many analysed prompts": [
    "每隔多少条已分析的提示运行一次",
    "التشغيل كل عدد من المطالبات المحللة",
  ],
  "Save interval": ["保存间隔", "حفظ الفاصل"],
  "Enter a whole number from 50 to 100000.": [
    "请输入 50 到 100000 之间的整数。",
    "أدخل عدداً صحيحاً من 50 إلى 100000.",
  ],
  "Saved. Changes apply at the next learning pass.": [
    "已保存。更改将在下一次学习时生效。",
    "تم الحفظ. تنطبق التغييرات في جولة التعلّم التالية.",
  ],
  "Save automatic profile cleanup?": [
    "保存自动画像清理设置？",
    "حفظ التنظيف التلقائي للملف الشخصي؟",
  ],
  prompts: ["个提示", "مطالبة"],
  "Analyse waiting prompts": ["分析等待处理的提示", "تحليل المطالبات المنتظرة"],
  "Pause the catch-up run?": ["暂停补齐任务？", "إيقاف مهمة اللحاق مؤقتاً؟"],
  "This pauses the catch-up run, so no model calls run until you resume it.": [
    "这会暂停补齐任务，在你恢复之前不会进行任何模型调用。",
    "يوقف هذا مهمة اللحاق مؤقتاً، فلن تُنفَّذ أي استدعاءات نموذج حتى تستأنفها.",
  ],
  "Pausing…": ["正在暂停…", "جارٍ الإيقاف المؤقت…"],
  "Re-analyse chat history": ["重新分析聊天记录", "إعادة تحليل سجل المحادثات"],
  "Analyse waiting prompts reads prompts already inside OMMS with the saved external API, 50 eligible prompts per analysis call. Completed history is not re-analysed. Preferences, patterns, and workflows are the outputs.":
    [
      "分析等待处理的提示使用已保存的外部 API，读取 OMMS 内已有的提示，每次分析调用处理 50 条符合条件的提示。不会重新分析已完成的历史记录。输出包括偏好、模式和工作流程。",
      "يقرأ تحليل المطالبات المنتظرة المطالبات الموجودة داخل OMMS عبر واجهة API الخارجية المحفوظة، بمعدل 50 مطالبة مؤهلة لكل اتصال تحليل. لا يُعاد تحليل السجل المكتمل. المخرجات هي التفضيلات والأنماط وسير العمل.",
    ],
  "Analysis calls are an estimate. Matching, deduplication, retries, and newly waiting prompts can add calls.":
    [
      "分析调用次数为估计值。匹配、去重、重试和新增的等待提示可能增加调用次数。",
      "اتصالات التحليل تقديرية. قد تضيف المطابقة وإزالة التكرار وإعادة المحاولة والمطالبات المنتظرة الجديدة اتصالات أخرى.",
    ],
  "Re-analyse chat history opens a forced profile-only import. It preserves your profile and project memories. Preview and confirmation are required. Each profile prompt can be forcibly re-analysed once.":
    [
      "重新分析聊天记录会打开强制仅导入画像的流程。现有画像和项目记忆将保留。必须先预览并确认。每条画像提示只能强制重新分析一次。",
      "تفتح إعادة تحليل سجل المحادثات استيراداً قسرياً للملف الشخصي فقط. تُحفظ ذاكرة المشروع وملفك الشخصي. تلزم المعاينة والتأكيد. يمكن إعادة تحليل كل مطالبة للملف الشخصي بالقوة مرة واحدة.",
    ],
  "Automatic import reads older conversations when a host starts. It populates project memories and user profile input. The first backfill fixes a cutoff; later turns use live capture.":
    [
      "自动导入在宿主启动时读取较早的对话，填充项目记忆和用户画像输入。首次回填固定截止时间，之后的轮次使用实时捕获。",
      "يقرأ الاستيراد التلقائي المحادثات الأقدم عند بدء المضيف. ويضيف ذاكرة المشروع ومدخلات الملف الشخصي. يثبت أول استيراد تاريخاً فاصلاً؛ وتستخدم الرسائل اللاحقة الالتقاط المباشر.",
    ],
  "A directory map links a recorded project folder to its current folder. Saved maps apply globally to every host at the next import or backfill run. Review changes before saving.":
    [
      "目录映射将记录的项目文件夹链接到当前文件夹。保存的映射在下次导入或回填时全局应用于所有宿主。保存前请检查更改。",
      "تربط خريطة المجلدات مجلد المشروع المسجل بمجلده الحالي. تنطبق الخرائط المحفوظة على جميع المضيفين في الاستيراد التالي. راجع التغييرات قبل الحفظ.",
    ],
  "Prompt date from must not be after Prompt date to.": [
    "提示开始日期不能晚于结束日期。",
    "يجب ألا يأتي تاريخ بدء المطالبات بعد تاريخ انتهائها.",
  ],
  "Profile batch size must be a positive integer.": [
    "画像批次大小必须为正整数。",
    "يجب أن يكون حجم دفعة الملف الشخصي عدداً صحيحاً موجباً.",
  ],
  Models: ["模型", "النماذج"],
  none: ["无", "لا يوجد"],
  "not ready": ["未就绪", "غير جاهز"],
  "Credentials (values hidden)": ["凭据（不显示内容）", "بيانات الاعتماد (القيم مخفية)"],
  set: ["已设置", "مضبوط"],
  "not set": ["未设置", "غير مضبوط"],
  "Effective model": ["当前使用模型", "النموذج المستخدم"],
  session: ["会话", "الجلسة"],
  "external API": ["外部 API", "واجهة API الخارجية"],
  unavailable: ["不可用", "غير متاح"],
  "Project override is active. Changes to the global file may not take effect here.": [
    "项目设置优先。全局文件的更改可能不会在此生效。",
    "إعدادات المشروع لها الأولوية. قد لا تسري تغييرات الملف العام هنا.",
  ],
  "Model choice": ["模型选择", "اختيار النموذج"],
  "Session model": ["会话模型", "نموذج الجلسة"],
  "Manual model": ["手动选择模型", "اختيار النموذج يدوياً"],
  "Manual provider/model": ["手动输入提供商/模型", "إدخال المزوّد/النموذج يدوياً"],
  "Model list unavailable. Enter provider/model manually.": [
    "模型列表不可用。请手动输入提供商/模型。",
    "قائمة النماذج غير متاحة. أدخل المزوّد/النموذج يدوياً.",
  ],
  // Model list reasons from src/importer/settings-models.ts; keep the keys identical.
  "OpenCode model list unavailable": ["OpenCode 模型列表不可用", "قائمة نماذج OpenCode غير متاحة"],
  "OMMS could not find OpenCode on this computer, so it cannot list OpenCode's models here. Type the model as provider/model, for example zai-coding-plan/glm-5.3. If OpenCode is installed, open an OpenCode session and reload this page.":
    [
      "OMMS 在这台电脑上找不到 OpenCode，因此无法在此列出 OpenCode 的模型。请按 提供商/模型 格式输入模型，例如 zai-coding-plan/glm-5.3。如果已安装 OpenCode，请打开一个 OpenCode 会话，然后重新加载此页面。",
      "لم يعثر OMMS على OpenCode في هذا الحاسوب، لذا لا يمكنه عرض نماذج OpenCode هنا. أدخل النموذج بصيغة المزوّد/النموذج، مثل zai-coding-plan/glm-5.3. إذا كان OpenCode مثبتاً، فافتح جلسة OpenCode ثم أعد تحميل هذه الصفحة.",
    ],
  "OpenCode took too long to send its model list. Reload this page to try again, or type the model as provider/model.":
    [
      "OpenCode 发送模型列表的时间过长。请重新加载此页面重试，或按 提供商/模型 格式输入模型。",
      "استغرق OpenCode وقتاً طويلاً لإرسال قائمة نماذجه. أعد تحميل هذه الصفحة للمحاولة مرة أخرى، أو أدخل النموذج بصيغة المزوّد/النموذج.",
    ],
  "OpenCode has no signed-in models. Run `opencode auth login`, then reload this page.": [
    "OpenCode 没有已登录的模型。请运行 `opencode auth login`，然后重新加载此页面。",
    "لا توجد في OpenCode نماذج مسجَّل الدخول إليها. شغّل `opencode auth login` ثم أعد تحميل هذه الصفحة.",
  ],
  "This OpenCode version sent a model list OMMS cannot read. Type the model as provider/model. Update OMMS if this continues.":
    [
      "此版本的 OpenCode 发送的模型列表 OMMS 无法读取。请按 提供商/模型 格式输入模型。如果问题持续，请更新 OMMS。",
      "أرسل هذا الإصدار من OpenCode قائمة نماذج لا يستطيع OMMS قراءتها. أدخل النموذج بصيغة المزوّد/النموذج. حدّث OMMS إذا استمرت المشكلة.",
    ],
  "OMMS could not read Pi's model list. Type the model as provider/model.": [
    "OMMS 无法读取 Pi 的模型列表。请按 提供商/模型 格式输入模型。",
    "تعذّر على OMMS قراءة قائمة نماذج Pi. أدخل النموذج بصيغة المزوّد/النموذج.",
  ],
  "Pi has no signed-in models. Sign in to a provider in Pi, then reload this page.": [
    "Pi 没有已登录的模型。请在 Pi 中登录一个提供商，然后重新加载此页面。",
    "لا توجد في Pi نماذج مسجَّل الدخول إليها. سجّل الدخول إلى مزوّد في Pi ثم أعد تحميل هذه الصفحة.",
  ],
  "Save model": ["保存模型", "حفظ النموذج"],
  "Save the {host} model?": ["保存 {host} 模型？", "حفظ نموذج {host}؟"],
  "Enter a model as provider/model.": [
    "按 提供商/模型 格式输入。",
    "أدخل النموذج بصيغة المزوّد/النموذج.",
  ],
  "Saved. New capture and profile work uses these settings.": [
    "已保存。下一次捕获和用户画像将使用这些设置。",
    "تم الحفظ. ستستخدم عمليات الالتقاط والملف الشخصي الجديدة هذه الإعدادات.",
  ],
  "Saved. OMMS now reads ~/.config/omms/omms.jsonc. The legacy config was kept.": [
    "已保存。OMMS 现在读取 ~/.config/omms/omms.jsonc，旧配置保留。",
    "تم الحفظ. يقرأ OMMS الآن الملف ~/.config/omms/omms.jsonc مع الاحتفاظ بالإعدادات القديمة.",
  ],
  "Current settings were reloaded; check the values and save again.": [
    "已重新加载当前设置；检查数值后再次保存。",
    "أُعيد تحميل الإعدادات الحالية. راجع القيم ثم احفظ مجدداً.",
  ],
  "Capture diagnostics": ["捕获诊断", "تشخيص الالتقاط"],
  "Time range": ["时间范围", "الفترة الزمنية"],
  "24 hours": ["24 小时", "24 ساعة"],
  "7 days": ["7 天", "7 أيام"],
  "30 days": ["30 天", "30 يوماً"],
  "90 days": ["90 天", "90 يوماً"],
  "Host / model": ["主机 / 模型", "المضيف / النموذج"],
  Saved: ["已保存", "محفوظ"],
  Skipped: ["已跳过", "متجاوز"],
  Failed: ["失败", "فشل"],
  Total: ["总数", "المجموع"],
  "Failure reasons": ["失败原因", "أسباب الفشل"],
  "Recent attempts": ["最近尝试", "المحاولات الأخيرة"],
  Time: ["时间", "الوقت"],
  Host: ["主机", "المضيف"],
  Source: ["来源", "المصدر"],
  Session: ["会话", "الجلسة"],
  Path: ["路径", "المسار"],
  Model: ["模型", "النموذج"],
  "Why the reply ended": ["回复结束的原因", "سبب انتهاء الرد"],
  "Reply parts": ["回复的组成部分", "أجزاء الرد"],
  Prompt: ["提示词长度", "طول الطلب"],
  Reply: ["回复长度", "طول الرد"],
  Duration: ["耗时", "المدة"],
  Outcome: ["结果", "النتيجة"],
  Reason: ["原因", "السبب"],
  "Save capture traces": ["保存捕获追踪", "حفظ تتبعات الالتقاط"],
  "Traces save parts of your conversations. OMMS hides keys and text you marked private, but the rest is saved. Keep tracing off unless you need it to find a problem.":
    [
      "追踪会保存部分对话内容。OMMS 会隐藏密钥和你标记为私密的文字，但其余内容会被保存。除非需要排查问题，否则请保持追踪关闭。",
      "تحفظ التتبعات أجزاء من محادثاتك. يخفي OMMS المفاتيح والنص الذي وسمته بأنه خاص، لكن يُحفظ الباقي. أبقِ التتبع متوقفاً إلا إذا احتجت إليه لإيجاد مشكلة.",
    ],
  "This project turns tracing off. The global switch cannot turn it on here.": [
    "此项目已关闭追踪。全局开关无法在此开启。",
    "أوقف هذا المشروع التتبع. لا يمكن للمفتاح العام تفعيله هنا.",
  ],
  "Trace retention (days)": ["追踪保留天数", "مدة حفظ التتبعات (بالأيام)"],
  "Attempt retention (days)": ["尝试记录保留天数", "مدة حفظ المحاولات (بالأيام)"],
  "Retry retention (hours)": ["重试保留小时数", "مدة حفظ إعادة المحاولة (بالساعات)"],
  "When the capture model cannot be reached, OMMS keeps the turn and tries again later. Waiting turns hold parts of your conversations, with keys and text you marked private hidden. 0 turns the queue off and deletes waiting turns.":
    [
      "捕获模型无法访问时，OMMS 会保留该轮对话并稍后重试。等待中的对话包含部分对话内容，密钥和你标记为私密的文字已隐藏。设为 0 会关闭队列并删除等待中的对话。",
      "عندما يتعذر الوصول إلى نموذج الالتقاط، يحتفظ OMMS بالجولة ويعيد المحاولة لاحقاً. تحتوي الجولات المنتظرة على أجزاء من محادثاتك، مع إخفاء المفاتيح والنص الذي وسمته بأنه خاص. القيمة 0 توقف قائمة الانتظار وتحذف الجولات المنتظرة.",
    ],
  "Turns waiting for retry": ["等待重试的对话", "الجولات المنتظرة لإعادة المحاولة"],
  "Retry now": ["立即重试", "أعد المحاولة الآن"],
  "Retrying now.": ["正在重试。", "تجري إعادة المحاولة الآن."],
  "A retry is already running.": ["重试已在运行。", "إعادة المحاولة قيد التشغيل بالفعل."],
  "These turns retry at the next Pi session start.": [
    "这些对话将在下次启动 Pi 会话时重试。",
    "ستُعاد محاولة هذه الجولات عند بدء جلسة Pi التالية.",
  ],
  "These turns retry at the next OpenCode session start.": [
    "这些对话将在下次启动 OpenCode 会话时重试。",
    "ستُعاد محاولة هذه الجولات عند بدء جلسة OpenCode التالية.",
  ],
  "These turns retry at the next Claude Code session start.": [
    "这些对话将在下次启动 Claude Code 会话时重试。",
    "ستُعاد محاولة هذه الجولات عند بدء جلسة Claude Code التالية.",
  ],
  // Claude Code has no host model: capture, profile learning, backfill, and imports use the external API.
  "Claude Code capture uses the external API.": [
    "Claude Code 捕获使用外部 API。",
    "يستخدم التقاط Claude Code واجهة API الخارجية.",
  ],
  "Claude Code capture is off. Complete the external API settings.": [
    "Claude Code 捕获已关闭。请完成外部 API 设置。",
    "التقاط Claude Code متوقف. أكمل إعدادات واجهة API الخارجية.",
  ],
  "Missing settings": ["缺少的设置", "الإعدادات الناقصة"],
  // Issue text from src/services/ai/live-model-choice.ts; keep the keys identical.
  "memoryModel is not configured": ["未配置 memoryModel", "لم يُضبط memoryModel"],
  "memoryApiUrl is not configured": ["未配置 memoryApiUrl", "لم يُضبط memoryApiUrl"],
  "memoryApiKey is not configured": ["未配置 memoryApiKey", "لم يُضبط memoryApiKey"],
  "memoryApiKey contains a placeholder value": [
    "memoryApiKey 包含占位值",
    "يحتوي memoryApiKey على قيمة نائبة",
  ],
  "Claude Code backfill always uses the external API. It has no backfill model setting.": [
    "Claude Code 回填始终使用外部 API，没有回填模型设置。",
    "يستخدم استيراد Claude Code دائماً واجهة API الخارجية، ولا يوجد له إعداد لنموذج الاستيراد.",
  ],
  "Claude Code transcripts folder": [
    "Claude Code 对话记录文件夹",
    "مجلد سجلات محادثات Claude Code",
  ],
  "Claude Code transcripts": ["Claude Code 对话记录", "سجلات محادثات Claude Code"],
  found: ["已找到", "موجود"],
  "not found": ["未找到", "غير موجود"],
  "Claude Code imports always use the external API.": [
    "Claude Code 导入始终使用外部 API。",
    "يستخدم استيراد Claude Code دائماً واجهة API الخارجية.",
  ],
  "Claude Code imports use the external API. Complete the external API settings.": [
    "Claude Code 导入使用外部 API。请完成外部 API 设置。",
    "يستخدم استيراد Claude Code واجهة API الخارجية. أكمل إعدادات واجهة API الخارجية.",
  ],
  "Trace files": ["追踪文件", "ملفات التتبع"],
  View: ["查看", "عرض"],
  Delete: ["删除", "حذف"],
  Health: ["健康检查", "فحص الحالة"],
  "Config files": ["配置文件", "ملفات الإعدادات"],
  "Memory store": ["记忆存储", "مخزن الذاكرة"],
  Embedding: ["嵌入模型", "نموذج التضمين"],
  "Web binding": ["网页服务绑定", "ربط خادم الويب"],
  "OpenCode model": ["OpenCode 模型", "نموذج OpenCode"],
  "Pi model": ["Pi 模型", "نموذج Pi"],
  "Capture failures (24 hours)": ["捕获失败（24 小时）", "فشل الالتقاط (24 ساعة)"],
  "OpenCode model test": ["OpenCode 模型测试", "اختبار نموذج OpenCode"],
  "Pi model test": ["Pi 模型测试", "اختبار نموذج Pi"],
  "Run checks": ["运行检查", "تشغيل الفحوصات"],
  "Run checks and test models": ["运行检查并测试模型", "تشغيل الفحوصات واختبار النماذج"],
  "Checking…": ["正在检查…", "جارٍ الفحص…"],
  pass: ["通过", "نجاح"],
  warn: ["警告", "تحذير"],
  fail: ["失败", "فشل"],
  "Import and backfill": ["导入和回填", "الاستيراد والاستكمال"],
  "Automatic import": ["自动导入", "الاستيراد التلقائي"],
  "Automatic import makes model calls. Changes apply at the next host start. Turning it off stops a running import after the current exchange.":
    [
      "自动导入会调用模型。更改在下次启动主机时生效。关闭后，正在运行的导入将在当前轮次结束后停止。",
      "يستدعي الاستيراد التلقائي النموذج. تسري التغييرات عند بدء المضيف التالي. يوقف التعطيل الاستيراد بعد التبادل الحالي.",
    ],
  "Import past chats automatically": ["自动导入过去的对话", "استيراد المحادثات السابقة تلقائياً"],
  "Backfill model": ["历史导入模型", "نموذج استيراد السجل"],
  "Save the backfill model?": ["保存历史导入模型？", "حفظ نموذج استيراد السجل؟"],
  "Turn automatic import off?": ["关闭自动导入？", "إيقاف الاستيراد التلقائي؟"],
  "Same as live capture": ["与实时捕获相同", "مثل الالتقاط المباشر"],
  "Saved. Changes apply at the next host start.": [
    "已保存。更改在下次启动主机时生效。",
    "تم الحفظ. تسري التغييرات عند بدء المضيف التالي.",
  ],
  State: ["状态", "الحالة"],
  "not started": ["尚未开始", "لم يبدأ"],
  "not-started": ["尚未开始", "لم يبدأ"],
  Imported: ["已导入", "مستورَد"],
  Pending: ["待处理", "معلّق"],
  "Unresolved sessions": ["目录未解析的会话", "جلسات بمجلدات غير محددة"],
  Cutoff: ["截止时间", "وقت القطع"],
  stopped: ["已停止", "توقف"],
  "Web app": ["网页应用", "تطبيق الويب"],
  "Start web app at login": ["登录时启动网页应用", "بدء تطبيق الويب عند تسجيل الدخول"],
  "Login item": ["登录启动项", "عنصر بدء تسجيل الدخول"],
  "not installed": ["未安装", "غير مثبّت"],
  "not-installed": ["未安装", "غير مثبّت"],
  installed: ["已安装", "مثبّت"],
  unsupported: ["不受支持", "غير مدعوم"],
  "no-runtime": ["缺少运行环境", "بيئة التشغيل غير متاحة"],
  "no-package": ["缺少软件包", "الحزمة غير متاحة"],
  "no-launcher": ["缺少启动器", "المشغّل غير متاح"],
  "Login items are unsupported on this platform.": [
    "此平台不支持登录启动项。",
    "عناصر بدء تسجيل الدخول غير مدعومة على هذا النظام.",
  ],
  "Install Node or Bun to start the web app at login.": [
    "安装 Node 或 Bun 后，网页应用才能在登录时启动。",
    "ثبّت Node أو Bun لبدء تطبيق الويب عند تسجيل الدخول.",
  ],
  "Use these commands to apply the change now:": [
    "使用以下命令立即应用更改：",
    "استخدم هذه الأوامر لتطبيق التغيير الآن:",
  ],
  "Saved. The login item changes at the next OpenCode or Pi start, or right away with the commands below. With Claude Code alone, run the command yourself.":
    [
      "已保存。登录启动项会在下次启动 OpenCode 或 Pi 时更新，也可以用下面的命令立即更新。只使用 Claude Code 时，请自己运行命令。",
      "تم الحفظ. يتغير عنصر بدء التشغيل عند بدء OpenCode أو Pi التالي، أو فوراً بالأوامر أدناه. إذا كنت تستخدم Claude Code وحده فشغّل الأمر بنفسك.",
    ],
  "History host": ["历史记录主机", "مضيف السجل"],
  Scope: ["范围", "النطاق"],
  "Current project": ["当前项目", "المشروع الحالي"],
  "All projects": ["所有项目", "كل المشاريع"],
  "Project directory": ["项目目录", "مجلد المشروع"],
  "Current directory": ["当前目录", "المجلد الحالي"],
  "Profile batch size": ["用户画像批量大小", "حجم دفعة الملف الشخصي"],
  "Force reimport": ["强制重新导入", "فرض إعادة الاستيراد"],
  "Skip memories": ["跳过记忆", "تجاوز الذكريات"],
  "Skip profile": ["跳过用户画像", "تجاوز الملف الشخصي"],
  "Import model": ["导入模型", "نموذج الاستيراد"],
  "Saved external API": ["已保存的外部 API", "واجهة API الخارجية المحفوظة"],
  "Preview (dry run)": ["预览（不写入）", "معاينة (تشغيل تجريبي)"],
  "Start import": ["开始导入", "بدء الاستيراد"],
  "Stop after the current step": ["完成当前步骤后停止", "التوقف بعد الخطوة الحالية"],
  running: ["运行中", "جارٍ التشغيل"],
  cancelling: ["正在取消", "جارٍ الإلغاء"],
  cancelled: ["已取消", "أُلغي"],
  done: ["已完成", "اكتمل"],
  failed: ["失败", "فشل"],
  units: ["单元", "وحدات"],
  "List sessions": ["列出会话", "عرض الجلسات"],
  "Refresh list": ["刷新列表", "تحديث القائمة"],
  "Advanced options": ["高级选项", "خيارات متقدمة"],
  "Hide advanced options": ["隐藏高级选项", "إخفاء الخيارات المتقدمة"],
  "default location": ["默认位置", "الموقع الافتراضي"],
  "Prompt date from": ["提示日期起", "تاريخ الطلب من"],
  "Prompt date to": ["提示日期止", "تاريخ الطلب إلى"],
  "Prompt dates are inclusive, use your time zone, and filter the turns inside each session, not the list. Empty dates include every turn.":
    [
      "提示日期包含首尾两天，按你所在时区计算，只筛选每个会话中的对话轮次，不筛选列表。留空则包含所有轮次。",
      "تواريخ الطلب شاملة لليومين، وتُحسب بمنطقتك الزمنية، وتُصفّي الأدوار داخل كل جلسة لا القائمة. تركها فارغة يشمل كل الأدوار.",
    ],
  "Sessions with directories that no longer exist": [
    "目录已不存在的会话",
    "جلسات لم تعد مجلداتها موجودة",
  ],
  "Show them and add a directory map": ["显示它们并添加目录映射", "اعرضها وأضف تعيين مجلد"],
  Selected: ["已选择", "المحدد"],
  "Select all matching": ["选择所有匹配项", "تحديد كل المطابق"],
  "Clear selection": ["清除选择", "مسح التحديد"],
  Select: ["选择", "تحديد"],
  Created: ["创建时间", "تاريخ الإنشاء"],
  "Resolved by": ["解析方式", "طريقة التحديد"],
  recorded: ["记录的目录", "المجلد المسجّل"],
  mapped: ["目录映射", "تعيين مجلد"],
  "project root": ["项目根目录", "جذر المشروع"],
  missing: ["缺失", "مفقود"],
  "No sessions match.": ["没有匹配的会话。", "لا توجد جلسات مطابقة."],
  Previous: ["上一页", "السابق"],
  Next: ["下一页", "التالي"],
  None: ["无", "لا شيء"],
  "Configured, not tested.": ["已配置，未测试。", "مُعدّ، لم يُختبر."],
  "An import with an OpenCode signed-in model runs from the terminal or with /memory-import-opencode-history in OpenCode.":
    [
      "使用 OpenCode 已登录模型的导入需在终端运行，或在 OpenCode 中使用 /memory-import-opencode-history。",
      "يتم الاستيراد بنموذج OpenCode المسجَّل الدخول من الطرفية أو بالأمر /memory-import-opencode-history داخل OpenCode.",
    ],
  "The chosen OpenCode model is not connected here. An import with an OpenCode signed-in model runs from the terminal or with /memory-import-opencode-history in OpenCode. Choose the external API for a web import.":
    [
      "所选 OpenCode 模型在此处未连接。使用 OpenCode 已登录模型的导入需在终端运行，或在 OpenCode 中使用 /memory-import-opencode-history。网页导入请选择外部 API。",
      "نموذج OpenCode المختار غير متصل هنا. يتم الاستيراد بنموذج OpenCode المسجَّل الدخول من الطرفية أو بالأمر /memory-import-opencode-history داخل OpenCode. اختر واجهة API الخارجية للاستيراد من الصفحة.",
    ],
  "Test models in Health": ["在健康检查中测试模型", "اختبر النماذج في قسم السلامة"],
  Import: ["导入", "استيراد"],
  sessions: ["个会话", "جلسات"],
  "1 session": ["1 个会话", "جلسة واحدة"],
  "List sessions first.": ["请先列出会话。", "اعرض الجلسات أولاً."],
  "Options changed. Refresh the session list first.": [
    "选项已更改。请先刷新会话列表。",
    "تغيّرت الخيارات. حدّث قائمة الجلسات أولاً.",
  ],
  "Select at least one session.": ["请至少选择一个会话。", "حدّد جلسة واحدة على الأقل."],
  "Select at most 1000 sessions one by one, or use Select all matching.": [
    "逐个选择最多 1000 个会话，或使用“选择所有匹配项”。",
    "حدّد 1000 جلسة كحد أقصى واحدة تلو الأخرى، أو استخدم «تحديد كل المطابق».",
  ],
  "Model readiness is unknown. Reload the page.": [
    "无法确定模型是否就绪。请重新加载页面。",
    "حالة جاهزية النموذج غير معروفة. أعد تحميل الصفحة.",
  ],
  "No import model is ready. Connect a model in OpenCode or complete the external API settings.": [
    "没有可用的导入模型。请在 OpenCode 中连接模型，或补全外部 API 设置。",
    "لا يوجد نموذج استيراد جاهز. اربط نموذجاً في OpenCode أو أكمل إعدادات واجهة API الخارجية.",
  ],
  "The external API is not ready": ["外部 API 未就绪", "واجهة API الخارجية غير جاهزة"],
  "The external API has no model chosen yet. Choose one in the External API settings.": [
    "外部 API 还没有选择模型。请在“外部 API”设置中选择一个。",
    "لم يُختر نموذج لواجهة API الخارجية بعد. اختر واحداً في إعدادات واجهة API الخارجية.",
  ],
  "The external API has no web address yet. Add it in the External API settings.": [
    "外部 API 还没有网址。请在“外部 API”设置中添加。",
    "لا يوجد عنوان ويب لواجهة API الخارجية بعد. أضفه في إعدادات واجهة API الخارجية.",
  ],
  "OMMS cannot find your external API key. Check the key in the External API settings.": [
    "OMMS 找不到你的外部 API 密钥。请在“外部 API”设置中检查密钥。",
    "لا يجد OMMS مفتاح واجهة API الخارجية. تحقّق من المفتاح في إعدادات واجهة API الخارجية.",
  ],
  "This external API provider cannot run imports. Choose another provider in the External API settings.":
    [
      "此外部 API 提供方无法运行导入。请在“外部 API”设置中选择其他提供方。",
      "لا يستطيع مزوّد واجهة API الخارجية هذا تشغيل الاستيراد. اختر مزوّداً آخر في إعدادات واجهة API الخارجية.",
    ],
  "Pi sessions folder or one .jsonl session file": [
    "Pi 会话文件夹或单个 .jsonl 会话文件",
    "مجلد جلسات Pi أو ملف جلسة ‎.jsonl واحد",
  ],
  "OpenCode database file": ["OpenCode 数据库文件", "ملف قاعدة بيانات OpenCode"],
  "Absolute path, for example on a mounted volume": [
    "绝对路径，例如已挂载卷上的路径",
    "مسار مطلق، مثلاً على وحدة تخزين مركّبة",
  ],
  "Use this source": ["使用此来源", "استخدم هذا المصدر"],
  Browse: ["浏览", "استعراض"],
  "Use the default location": ["使用默认位置", "استخدم الموقع الافتراضي"],
  "Chosen source": ["已选来源", "المصدر المختار"],
  Choose: ["选择", "اختيار"],
  "Only the first 500 entries are shown.": ["仅显示前 500 项。", "تُعرض أول 500 عنصر فقط."],
  "Reload the page before saving again.": [
    "再次保存前请重新加载页面。",
    "أعد تحميل الصفحة قبل الحفظ مرة أخرى.",
  ],
  "The current settings could not be reloaded. Reload the page.": [
    "无法重新加载当前设置。请重新加载页面。",
    "تعذّر إعادة تحميل الإعدادات الحالية. أعد تحميل الصفحة.",
  ],
  Log: ["日志", "السجل"],
  "Capture attempts only": ["仅显示捕获尝试", "محاولات الالتقاط فقط"],
  Refresh: ["刷新", "تحديث"],
  "Copy log path": ["复制日志路径", "نسخ مسار السجل"],
  "Log lines": ["日志行", "أسطر السجل"],
  "No log has been written yet.": ["尚未写入日志。", "لم يُكتب سجل بعد."],
  "Loading log…": ["正在加载日志…", "جارٍ تحميل السجل…"],
  Level: ["级别", "المستوى"],
  Warning: ["警告", "تحذير"],
  Error: ["错误", "خطأ"],
  info: ["信息", "معلومات"],
  error: ["错误", "خطأ"],
  "Level guessed from the message": ["级别由消息内容推测", "المستوى مُخمَّن من نص الرسالة"],
  "Copy visible records": ["复制可见记录", "نسخ السجلات المعروضة"],
  Copied: ["已复制", "تم النسخ"],
  "No matching log records.": ["没有匹配的日志记录。", "لا توجد سجلات مطابقة."],
  "External API": ["外部 API", "واجهة API الخارجية"],
  "An OpenAI- or Anthropic-compatible endpoint that OpenCode, Pi, Claude Code and Antigravity can use for capture and backfill. Claude Code and Antigravity need it for capture.":
    [
      "兼容 OpenAI 或 Anthropic 的端点，OpenCode、Pi、Claude Code 和 Antigravity 都可以用它来保存记忆和补录。Claude Code 和 Antigravity 的捕获必须使用它。",
      "نقطة نهاية متوافقة مع OpenAI أو Anthropic يمكن لـ OpenCode وPi وClaude Code وAntigravity استخدامها للالتقاط والتعبئة اللاحقة. يحتاجها Claude Code وAntigravity للالتقاط.",
    ],
  Provider: ["提供商", "المزوّد"],
  "API URL": ["API 地址", "عنوان API"],
  "API key": ["API 密钥", "مفتاح API"],
  "Save endpoint": ["保存端点", "حفظ نقطة النهاية"],
  "Nothing to save.": ["没有需要保存的内容。", "لا يوجد ما يُحفظ."],
  "Key source": ["密钥来源", "مصدر المفتاح"],
  "environment variable": ["环境变量", "متغير البيئة"],
  "key file": ["密钥文件", "ملف المفتاح"],
  "set in the config file": ["在配置文件中设置", "مضبوط في ملف الإعدادات"],
  "resolves in the web app": ["可在网页应用中解析", "يُقرأ في تطبيق الويب"],
  "does not resolve in the web app": ["无法在网页应用中解析", "لا يُقرأ في تطبيق الويب"],
  "A login web app does not see variables set only in a shell profile; a key file works everywhere.":
    [
      "登录时启动的网页应用看不到仅在 shell 配置文件中设置的变量；密钥文件在任何地方都可用。",
      "تطبيق الويب الذي يبدأ عند تسجيل الدخول لا يرى المتغيرات المضبوطة في ملف الصدفة فقط؛ ملف المفتاح يعمل في كل مكان.",
    ],
  "The key does not resolve in this web app. Save it to a key file instead.": [
    "此网页应用无法解析该密钥。请改为保存到密钥文件。",
    "لا يُقرأ المفتاح في تطبيق الويب هذا. احفظه في ملف مفتاح بدلاً من ذلك.",
  ],
  "Environment variable": ["环境变量", "متغير البيئة"],
  "Key file": ["密钥文件", "ملف المفتاح"],
  "Save key to a private file": ["将密钥保存到私有文件", "حفظ المفتاح في ملف خاص"],
  "Variable name": ["变量名", "اسم المتغير"],
  "Key file path": ["密钥文件路径", "مسار ملف المفتاح"],
  "Key file name": ["密钥文件名", "اسم ملف المفتاح"],
  "The key is written to ~/.config/omms/secrets/ readable only by you. It is never shown again.": [
    "密钥写入 ~/.config/omms/secrets/，仅你可读，之后不再显示。",
    "يُكتب المفتاح في ~/.config/omms/secrets/ ولا يقرؤه غيرك، ولن يُعرض مرة أخرى.",
  ],
  "Save key source": ["保存密钥来源", "حفظ مصدر المفتاح"],
  "Key source saved.": ["密钥来源已保存。", "تم حفظ مصدر المفتاح."],
  "A key file with this name exists. Replace it?": [
    "已存在同名密钥文件。要替换吗？",
    "يوجد ملف مفتاح بهذا الاسم. هل تريد استبداله؟",
  ],
  "Enter a variable name such as ZAI_API_KEY": [
    "请输入变量名，例如 ZAI_API_KEY",
    "أدخل اسم متغير مثل ZAI_API_KEY",
  ],
  "Enter the path of a key file": ["请输入密钥文件路径", "أدخل مسار ملف المفتاح"],
  "Name the key file with letters, digits, dashes, or underscores": [
    "密钥文件名只能包含字母、数字、短横线或下划线",
    "سمِّ ملف المفتاح بحروف أو أرقام أو شرطات أو شرطات سفلية",
  ],
  "Paste the key": ["请粘贴密钥", "الصق المفتاح"],
  Test: ["测试", "اختبار"],
  "External API needs": ["外部 API 缺少", "تحتاج واجهة API الخارجية إلى"],
  "Automatic import makes model calls. A model change applies at the next run. Turning it off stops a running import after the current exchange.":
    [
      "自动导入会调用模型。模型更改在下次运行时生效。关闭后，正在进行的导入会在当前对话完成后停止。",
      "يستدعي الاستيراد التلقائي النماذج. يسري تغيير النموذج في التشغيل التالي. إيقافه يوقف الاستيراد الجاري بعد المحادثة الحالية.",
    ],
  "Saved. Changes apply at the next run.": [
    "已保存。更改在下次运行时生效。",
    "تم الحفظ. تسري التغييرات في التشغيل التالي.",
  ],
  paused: ["已暂停", "متوقف مؤقتاً"],
  "started from auto": ["自动启动", "بدأ تلقائياً"],
  "started from web": ["从网页启动", "بدأ من الويب"],
  "started from cli": ["从终端启动", "بدأ من الطرفية"],
  "started from slash": ["从斜杠命令启动", "بدأ من أمر الشرطة المائلة"],
  "Minutes left": ["剩余分钟", "الدقائق المتبقية"],
  unknown: ["未知", "غير معروف"],
  about: ["约", "حوالي"],
  Pause: ["暂停", "إيقاف مؤقت"],
  Resume: ["继续", "استئناف"],
  "Pausing after the current exchange.": [
    "将在当前对话完成后暂停。",
    "سيتوقف مؤقتاً بعد المحادثة الحالية.",
  ],
  "Backfill started.": ["回填已开始。", "بدأ الاستيراد."],
  "The list is still loading. Try again in a moment.": [
    "列表仍在加载。请稍后再试。",
    "لا تزال القائمة قيد التحميل. حاول مرة أخرى بعد لحظة.",
  ],
  "Paused. No import starts until you resume.": [
    "已暂停。恢复前不会开始导入。",
    "تم الإيقاف مؤقتاً. لن يبدأ أي استيراد حتى تستأنفه.",
  ],
  "Directory maps": ["目录映射", "خرائط المجلدات"],
  "Map a directory that was moved or deleted to the project it belongs to. A change applies to the next import or backfill run.":
    [
      "将已移动或删除的目录映射到其所属项目。更改在下次导入或回填时生效。",
      "اربط مجلداً نُقل أو حُذف بالمشروع الذي ينتمي إليه. يسري التغيير في الاستيراد التالي.",
    ],
  "Saved maps": ["已保存的映射", "الخرائط المحفوظة"],
  Keep: ["保留", "إبقاء"],
  Remove: ["移除", "إزالة"],
  "Unresolved directories": ["无法解析的目录", "مجلدات غير محلولة"],
  "No unresolved directories in the latest run.": [
    "最近一次运行没有无法解析的目录。",
    "لا توجد مجلدات غير محلولة في آخر تشغيل.",
  ],
  "No suggestion found.": ["未找到建议。", "لم يُعثر على اقتراح."],
  "Target directory": ["目标目录", "المجلد الهدف"],
  "Saved. Maps apply to the next import or backfill run.": [
    "已保存。映射在下次导入或回填时生效。",
    "تم الحفظ. تسري الخرائط في الاستيراد التالي.",
  ],
  "Memory language": ["记忆语言", "لغة الذاكرة"],
  "The language that new memory summaries are written in. Automatic detects it from your prompt, but a Latin-script prompt under 100 characters counts as English.":
    [
      "新记忆摘要使用的语言。“自动”会根据你的提示检测语言，但少于 100 个字符的拉丁字母提示按英语处理。",
      "اللغة التي تُكتب بها ملخصات الذاكرة الجديدة. يكتشفها الوضع التلقائي من موجّهك، لكن الموجّه بالأحرف اللاتينية الأقصر من 100 حرف يُعدّ إنجليزياً.",
    ],
  "Summary language": ["摘要语言", "لغة الملخص"],
  Appearance: ["外观", "المظهر"],
  Theme: ["主题", "السمة"],
  "Theme mode": ["主题模式", "وضع السمة"],
  System: ["系统", "النظام"],
  Light: ["浅色", "فاتح"],
  Dark: ["深色", "داكن"],
  "Light theme": ["浅色主题", "السمة الفاتحة"],
  "Dark theme": ["深色主题", "السمة الداكنة"],
  "On screen now": ["当前显示", "معروضة الآن"],
  "No theme matches.": ["没有匹配的主题。", "لا توجد سمة مطابقة."],
  "Filter themes": ["筛选主题", "تصفية السمات"],
  "System follows your operating system and switches between the light and the dark theme. The choice stays in this browser.":
    [
      "“系统”跟随操作系统，在浅色和深色主题之间切换。此选择只保存在此浏览器中。",
      "يتبع «النظام» نظام التشغيل ويبدّل بين السمة الفاتحة والداكنة. يبقى الاختيار في هذا المتصفح.",
    ],
  "Date and time": ["日期和时间", "التاريخ والوقت"],
  "How dates and times show in this web app. The choice stays in this browser.": [
    "此网页应用中日期和时间的显示方式。此选择只保存在此浏览器中。",
    "طريقة عرض التواريخ والأوقات في تطبيق الويب هذا. يبقى الاختيار في هذا المتصفح.",
  ],
  "Date format": ["日期格式", "تنسيق التاريخ"],
  "Time format": ["时间格式", "تنسيق الوقت"],
  "Day month year": ["日 月 年", "يوم شهر سنة"],
  "Month day year": ["月 日 年", "شهر يوم سنة"],
  "Year-month-day": ["年-月-日", "سنة-شهر-يوم"],
  "24-hour": ["24 小时制", "24 ساعة"],
  "12-hour": ["12 小时制", "12 ساعة"],
  Automatic: ["自动", "تلقائي"],
  "Saved. New memories use this language.": [
    "已保存。新记忆将使用此语言。",
    "تم الحفظ. ستستخدم الذكريات الجديدة هذه اللغة.",
  ],
  "Change the summary language?": ["更改摘要语言？", "تغيير لغة الملخص؟"],
  "Claude Code folder": ["Claude Code 文件夹", "مجلد Claude Code"],
  "Set this when Claude Code does not use ~/.claude, for example when you start it with CLAUDE_CONFIG_DIR. Leave it empty to use the default.":
    [
      "当 Claude Code 不使用 ~/.claude 时（例如用 CLAUDE_CONFIG_DIR 启动它），请设置此项。留空则使用默认文件夹。",
      "اضبط هذا عندما لا يستخدم Claude Code المجلد ‎~/.claude، مثلاً عند تشغيله مع CLAUDE_CONFIG_DIR. اتركه فارغاً لاستخدام المجلد الافتراضي.",
    ],
  "Save folder": ["保存文件夹", "حفظ المجلد"],
  "Save the Claude Code folder?": ["保存 Claude Code 文件夹？", "حفظ مجلد Claude Code؟"],
  "Transcripts folder in use": ["正在使用的会话记录文件夹", "مجلد سجلات الجلسات المستخدم"],
  From: ["来源", "المصدر"],
  "this setting": ["此设置", "هذا الإعداد"],
  "the CLAUDE_CONFIG_DIR variable of the web app": [
    "网页应用的 CLAUDE_CONFIG_DIR 变量",
    "متغير CLAUDE_CONFIG_DIR لتطبيق الويب",
  ],
  "the default folder": ["默认文件夹", "المجلد الافتراضي"],
  "This folder does not exist. Claude Code capture and import will not work:": [
    "此文件夹不存在。Claude Code 的捕获和导入将无法工作：",
    "هذا المجلد غير موجود. لن يعمل الالتقاط والاستيراد في Claude Code:",
  ],
  "Enter a full path, or a path that starts with ~/.": [
    "请输入完整路径，或以 ~/ 开头的路径。",
    "أدخل مساراً كاملاً، أو مساراً يبدأ بـ ‎~/.",
  ],
  "Saved. Capture and import use this folder now.": [
    "已保存。捕获和导入现在使用此文件夹。",
    "تم الحفظ. يستخدم الالتقاط والاستيراد هذا المجلد الآن.",
  ],
  "Running version": ["运行版本", "الإصدار الجاري"],
  "Global command": ["全局命令", "الأمر العام"],
  "not installed globally": ["未全局安装", "غير مثبت عمومياً"],
  "A newer OMMS copy runs in place of the global install. The global install is optional. To update it:":
    [
      "正在运行的是更新的 OMMS 副本，而不是全局安装。全局安装是可选的。更新方法：",
      "تعمل نسخة OMMS أحدث بدلاً من التثبيت العام. التثبيت العام اختياري. لتحديثه:",
    ],
  "The global install is newer than the running OMMS. The next OpenCode, Pi, Claude Code or Antigravity session start replaces the web app.":
    [
      "全局安装比正在运行的 OMMS 更新。下次在 OpenCode、Pi、Claude Code 或 Antigravity 中开始会话时将替换网页应用。",
      "التثبيت العام أحدث من OMMS الجاري. ستستبدل بداية الجلسة التالية في OpenCode أو Pi أو Claude Code أو Antigravity تطبيق الويب.",
    ],
  "OMMS is not installed globally. A global install is optional.": [
    "OMMS 未全局安装。全局安装是可选的。",
    "OMMS غير مثبت عمومياً. التثبيت العام اختياري.",
  ],
  "Keys and access": ["密钥与访问", "المفاتيح والوصول"],
  "not needed": ["不需要", "غير مطلوب"],
  "External API key": ["外部 API 密钥", "مفتاح واجهة API الخارجية"],
  "Embedding server key": ["嵌入服务器密钥", "مفتاح خادم التضمين"],
  "Capture and profile learning through the external API. Claude Code and Antigravity always use it.":
    [
      "通过外部 API 进行捕获和用户画像学习。Claude Code 和 Antigravity 始终使用它。",
      "الالتقاط وتعلّم الملف الشخصي عبر واجهة API الخارجية. يستخدمه Claude Code وAntigravity دائماً.",
    ],
  "Sent to an embedding server on another machine.": [
    "发送给另一台机器上的嵌入服务器。",
    "يُرسَل إلى خادم تضمين على جهاز آخر.",
  ],
  "Let scripts and other computers call the web app's API.": [
    "允许脚本和其他电脑调用网页应用的 API。",
    "تتيح للبرامج النصية والحواسيب الأخرى استدعاء واجهة API لتطبيق الويب.",
  ],
  "Asks for a user name and password before the page opens.": [
    "打开页面前要求输入用户名和密码。",
    "يطلب اسم مستخدم وكلمة مرور قبل فتح الصفحة.",
  ],
  "External API card": ["外部 API 卡片", "بطاقة واجهة API الخارجية"],
  "Embedding card": ["嵌入卡片", "بطاقة التضمين"],
  "Table below": ["下方表格", "الجدول أدناه"],
  "Form below": ["下方表单", "النموذج أدناه"],
  "API tokens": ["API 令牌", "رموز API"],
  "Browser password": ["浏览器密码", "كلمة مرور المتصفح"],
  "The config file still sets webServerApiToken. OMMS imported it once as the token “from config file” and no longer reads the key. Use the token table instead.":
    [
      "配置文件仍设置了 webServerApiToken。OMMS 已将其导入一次，作为令牌“from config file”，之后不再读取该键。请改用令牌表。",
      "لا يزال ملف الإعدادات يضبط webServerApiToken. استورده OMMS مرة واحدة كرمز باسم “from config file” ولم يعد يقرأ هذا المفتاح. استخدم جدول الرموز بدلاً منه.",
    ],
  "Open this page on the computer that runs OMMS to manage tokens and the password.": [
    "请在运行 OMMS 的电脑上打开此页面，以管理令牌和密码。",
    "افتح هذه الصفحة على الحاسوب الذي يشغّل OMMS لإدارة الرموز وكلمة المرور.",
  ],
  "Revoke this token? Scripts that use it stop working.": [
    "撤销此令牌？使用它的脚本将停止工作。",
    "إلغاء هذا الرمز؟ ستتوقف البرامج النصية التي تستخدمه عن العمل.",
  ],
  "No browser password is set.": ["未设置浏览器密码。", "لم تُضبط كلمة مرور للمتصفح."],
  "A browser password is set for user": [
    "已为以下用户设置浏览器密码：",
    "ضُبطت كلمة مرور المتصفح للمستخدم",
  ],
  "A browser password is set for your computer user name.": [
    "已为你的电脑用户名设置浏览器密码。",
    "ضُبطت كلمة مرور المتصفح لاسم مستخدم حاسوبك.",
  ],
  "User name": ["用户名", "اسم المستخدم"],
  Password: ["密码", "كلمة المرور"],
  "Save password": ["保存密码", "حفظ كلمة المرور"],
  "Clear password": ["清除密码", "مسح كلمة المرور"],
  "Saved. Restart the web app to use the new browser password.": [
    "已保存。重启网页应用以使用新的浏览器密码。",
    "تم الحفظ. أعد تشغيل تطبيق الويب لاستخدام كلمة مرور المتصفح الجديدة.",
  ],
  Name: ["名称", "الاسم"],
  Expires: ["过期时间", "تاريخ الانتهاء"],
  "Last used": ["上次使用", "آخر استخدام"],
  Never: ["永不", "أبداً"],
  Revoke: ["撤销", "إلغاء"],
  Copy: ["复制", "نسخ"],
  "Copy this token now. It will not be shown again.": [
    "请立即复制此令牌。它不会再次显示。",
    "انسخ هذا الرمز الآن. لن يُعرض مرة أخرى.",
  ],
  "Token name": ["令牌名称", "اسم الرمز"],
  "Expires after": ["有效期", "ينتهي بعد"],
  "Generate token": ["生成令牌", "إنشاء رمز"],
  All: ["全部", "الكل"],
  Kind: ["类型", "النوع"],
  "Built-in model": ["内置模型", "النموذج المدمج"],
  "OpenAI-compatible server": ["OpenAI 兼容服务器", "خادم متوافق مع OpenAI"],
  "Server URL": ["服务器 URL", "عنوان URL للخادم"],
  "Vector size": ["向量维度", "حجم المتجه"],
  "Stored memories": ["已存储的记忆", "الذكريات المخزنة"],
  "Re-embedding": ["正在重新嵌入", "جارٍ إعادة التضمين"],
  "Re-embed finished.": ["重新嵌入已完成。", "اكتملت إعادة التضمين."],
  "Re-embed failed": ["重新嵌入失败", "فشلت إعادة التضمين"],
  Retry: ["重试", "إعادة المحاولة"],
  Lock: ["锁定", "قفل"],
  "Unlock to change": ["解锁以更改", "افتح القفل للتغيير"],
  "This model lets OMMS find memories by meaning. If you change it, OMMS must process every saved memory again before search works well.":
    [
      "这个模型让 OMMS 按含义查找记忆。更换后，OMMS 必须重新处理每条已保存的记忆，搜索才能正常工作。",
      "يتيح هذا النموذج لـ OMMS العثور على الذكريات بحسب معناها. إذا غيّرته، فعلى OMMS معالجة كل ذكرى محفوظة من جديد قبل أن يعمل البحث جيداً.",
    ],
  Preset: ["预设", "إعداد مسبق"],
  Custom: ["自定义", "مخصص"],
  "No key": ["无密钥", "بلا مفتاح"],
  "Keep the saved key": ["保留已保存的密钥", "الاحتفاظ بالمفتاح المحفوظ"],
  Apply: ["应用", "تطبيق"],
  Cancel: ["取消", "إلغاء"],
  "Test passed. Vector size": ["测试通过。向量维度", "نجح الاختبار. حجم المتجه"],
  "Test failed": ["测试失败", "فشل الاختبار"],
  "Every stored memory will be re-embedded": [
    "所有已存储的记忆都将重新嵌入",
    "ستُعاد عملية تضمين كل الذكريات المخزنة",
  ],
  "The hosted server is called once for each memory, which may cost money.": [
    "托管服务器会为每条记忆调用一次，可能产生费用。",
    "يُستدعى الخادم المستضاف مرة لكل ذكرى، وقد يكلّف ذلك مالاً.",
  ],
  "Search results are poor until the re-embed ends.": [
    "在重新嵌入结束前，搜索结果质量较差。",
    "تكون نتائج البحث ضعيفة حتى تنتهي إعادة التضمين.",
  ],
  "Restart open OpenCode and Pi sessions after the change.": [
    "更改后请重启已打开的 OpenCode 和 Pi 会话。",
    "أعد تشغيل جلسات OpenCode وPi المفتوحة بعد التغيير.",
  ],
  "Profile learning": ["用户画像学习", "تعلّم الملف الشخصي"],
  "Catch up analyses every waiting prompt with the saved external API, 50 prompts for each model call.":
    [
      "补齐会使用已保存的外部 API 分析所有等待中的提示词，每次模型调用处理 50 条。",
      "يحلّل اللحاق كل الطلبات المنتظرة عبر واجهة API الخارجية المحفوظة، 50 طلباً لكل استدعاء للنموذج.",
    ],
  "Open this page on the computer that runs OMMS to start a catch-up run.": [
    "请在运行 OMMS 的电脑上打开此页面以开始补齐。",
    "افتح هذه الصفحة على الحاسوب الذي يشغّل OMMS لبدء اللحاق.",
  ],
  "Prompts waiting for profile learning": [
    "等待用户画像学习的提示词",
    "الطلبات المنتظرة لتعلّم الملف الشخصي",
  ],
  "Model calls": ["模型调用次数", "استدعاءات النموذج"],
  "Batches done": ["已完成批次", "الدفعات المكتملة"],
  "Prompts waiting": ["等待中的提示词", "الطلبات المنتظرة"],
  Paused: ["已暂停", "متوقف مؤقتاً"],
  Finished: ["已完成", "اكتمل"],
  Stopped: ["已停止", "توقّف"],
  "Catch up profile": ["补齐用户画像", "اللحاق بالملف الشخصي"],
  "Start profile learning for the waiting prompts? Model calls": [
    "为等待中的提示词开始用户画像学习？模型调用次数",
    "بدء تعلّم الملف الشخصي للطلبات المنتظرة؟ عدد استدعاءات النموذج",
  ],
  "never used before": ["从未使用", "لم يُستخدم من قبل"],
  "A newer catch-up run took over.": ["较新的补齐任务已接管。", "تولّت عملية لحاق أحدث المهمة."],
  "Browser password cleared. Restart the web app to turn it off.": [
    "浏览器密码已清除。重启网页应用以关闭它。",
    "تم مسح كلمة مرور المتصفح. أعد تشغيل تطبيق الويب لإيقافها.",
  ],
  Actions: ["操作", "الإجراءات"],
  "All exchanges are done. Learning the profile from the imported prompts": [
    "所有对话已完成。正在从导入的提示中学习画像",
    "اكتملت كل المحادثات. يجري تعلّم الملف الشخصي من المطالبات المستوردة",
  ],
  batches: ["批", "دفعات"],
  "Change it in": ["修改位置", "مكان التغيير"],
  "Check them, then press Save maps.": ["请检查后点击保存映射。", "راجعها ثم اضغط حفظ الخرائط."],
  Credential: ["凭据", "بيانات الاعتماد"],
  Email: ["邮箱", "البريد الإلكتروني"],
  Filled: ["已填写", "تم الملء"],
  "Finds the project each missing directory belongs to, mostly the main repository of a deleted worktree, and fills it in for you to check. Nothing is saved until you press Save maps.":
    [
      "为每个缺失的目录找到所属项目（多为已删除工作树的主仓库），并填入供你检查。点击保存映射之前不会保存任何内容。",
      "يعثر على المشروع الذي ينتمي إليه كل مجلد مفقود، وغالباً المستودع الرئيسي لشجرة عمل محذوفة، ويملؤه لتراجعه. لا يُحفظ شيء حتى تضغط حفظ الخرائط.",
    ],
  Hosts: ["主机", "المضيفات"],
  "Import status": ["导入状态", "حالة الاستيراد"],
  "in use": ["使用中", "قيد الاستخدام"],
  "Last run": ["上次运行", "آخر تشغيل"],
  "Last update": ["最后更新", "آخر تحديث"],
  "Learning profile": ["正在学习画像", "يجري تعلّم الملف الشخصي"],
  "Merge into": ["合并到", "دمج في"],
  "Merge this profile into the other one? The source profile is turned off, not deleted.": [
    "将此画像合并到另一个画像？源画像会被停用，不会被删除。",
    "دمج هذا الملف الشخصي في الآخر؟ يُوقَف الملف المصدر ولا يُحذف.",
  ],
  "Merged.": ["已合并。", "تم الدمج."],
  "model not recorded": ["未记录模型", "لم يُسجَّل نموذج"],
  model: ["个模型", "نموذج"],
  models: ["个模型", "نماذج"],
  "No directory recorded": ["未记录目录", "لم يُسجَّل مجلد"],
  "No suggestion": ["无建议", "لا اقتراح"],
  "Not started": ["未开始", "لم يبدأ"],
  "OMMS keeps one profile for each git email. A folder whose repository has its own email starts a second profile. Choose the profile that is yours, or merge the extra one into it.":
    [
      "OMMS 为每个 git 邮箱保留一个画像。若某文件夹的仓库设置了自己的邮箱，就会产生第二个画像。请选择属于你的画像，或把多余的画像合并进去。",
      "يحتفظ OMMS بملف شخصي لكل بريد git. المجلد الذي يملك مستودعه بريداً خاصاً يبدأ ملفاً شخصياً ثانياً. اختر ملفك الشخصي، أو ادمج الملف الزائد فيه.",
    ],
  "Outcomes by host": ["各主机结果", "النتائج حسب المضيف"],
  "Partly imported": ["部分已导入", "مستورد جزئياً"],
  Patterns: ["模式", "الأنماط"],
  pending: ["待处理", "معلّق"],
  Preferences: ["偏好", "التفضيلات"],
  Profiles: ["画像", "الملفات الشخصية"],
  "Prompts analysed": ["已分析提示", "المطالبات المحلَّلة"],
  Running: ["运行中", "قيد التشغيل"],
  "Saved maps apply to every host.": [
    "已保存的映射适用于所有主机。",
    "تنطبق الخرائط المحفوظة على كل المضيفات.",
  ],
  "Saved: a memory was stored. Skipped: the model or a rule found nothing worth keeping, or the turn was private or trivial. Failed: the attempt hit an error. Total: the three added up. Each percentage is a share of its row's total.":
    [
      "已保存：存储了一条记忆。已跳过：模型或规则认为没有值得保留的内容，或该轮为私密或琐碎内容。失败：尝试出错。总计：三者之和。每个百分比是该行总计中的占比。",
      "محفوظ: خُزّنت ذاكرة. متجاوز: لم يجد النموذج أو قاعدة ما يستحق الحفظ، أو كانت الجولة خاصة أو تافهة. فشل: واجهت المحاولة خطأ. الإجمالي: مجموع الثلاثة. كل نسبة هي حصة من إجمالي صفها.",
    ],
  "Saved. OMMS now uses this profile in every folder.": [
    "已保存。OMMS 现在在所有文件夹中使用此画像。",
    "تم الحفظ. يستخدم OMMS هذا الملف الشخصي الآن في كل المجلدات.",
  ],
  Directories: ["目录数", "عدد المجلدات"],
  "No target chosen": ["尚未选择目标", "لم يُختر مجلد مستهدف"],
  "Smart resolve directories": ["智能解析目录", "حلّ المجلدات تلقائياً"],
  Exact: ["精确", "مطابقة تامة"],
  "Name match": ["名称匹配", "مطابقة بالاسم"],
  Guess: ["猜测", "تخمين"],
  Confidence: ["可信度", "درجة الثقة"],
  "Temporary folder": ["临时文件夹", "مجلد مؤقت"],
  "node_modules folder": ["node_modules 文件夹", "مجلد node_modules"],
  "App data folder": ["应用数据文件夹", "مجلد بيانات التطبيقات"],
  "Skills folder": ["技能文件夹", "مجلد المهارات"],
  "Rows with a target": ["已有目标的行数", "عدد الصفوف ذات المجلد المستهدف"],
  "Smart resolve shows each proposed map and ignore in a dialog. Tick the ones to keep, then press Confirm. Nothing is saved before that.":
    [
      "智能解析会在对话框中列出每个建议的映射和忽略项。勾选要保留的项，然后点击确认。在此之前不会保存任何内容。",
      "يعرض الحلّ التلقائي كل خريطة مقترحة وكل تجاهل مقترح في مربع حوار. حدّد ما تريد الاحتفاظ به، ثم اضغط تأكيد. لا يُحفظ شيء قبل ذلك.",
    ],
  "Suggested to ignore": ["建议忽略", "مقترح للتجاهل"],
  Ignore: ["忽略", "تجاهل"],
  Restore: ["恢复", "استعادة"],
  "No target": ["无目标", "بلا مجلد مستهدف"],
  "Save this map": ["保存此映射", "حفظ هذه الخريطة"],
  "Tick the maps and ignores to keep, then press Confirm to save them. Saved maps apply to every host on the next import or backfill run.":
    [
      "勾选要保留的映射和忽略项，然后点击确认保存。保存的映射将在所有主机的下一次导入或回填时生效。",
      "حدّد الخرائط وعناصر التجاهل التي تريد الاحتفاظ بها، ثم اضغط تأكيد لحفظها. تسري الخرائط المحفوظة على كل المضيفات في عملية الاستيراد أو الاستكمال التالية.",
    ],
  "Nothing to save. Type a target in a row, or press Ignore for folders that are not projects.": [
    "没有可保存的内容。请在行中输入目标，或对不是项目的文件夹点击忽略。",
    "لا يوجد ما يُحفظ. اكتب مجلداً مستهدفاً في صف، أو اضغط تجاهل للمجلدات التي ليست مشاريع.",
  ],
  "Pick a known project, enter a target directory, or mark folders to ignore below, then press Confirm.":
    [
      "请在下方选择已知项目、输入目标目录或标记要忽略的文件夹，然后点击确认。",
      "اختر مشروعاً معروفاً أو أدخل مجلداً مستهدفاً أو حدّد مجلدات لتجاهلها أدناه، ثم اضغط تأكيد.",
    ],
  "Known project": ["已知项目", "مشروع معروف"],
  "Choose a known project": ["选择已知项目", "اختر مشروعاً معروفاً"],
  "Marked to ignore": ["已标记忽略", "محدّد للتجاهل"],
  "Or type a target directory": ["或输入目标目录", "أو اكتب مجلداً مستهدفاً"],
  "Ignore remaining": ["忽略剩余项", "تجاهل الباقي"],
  "Mixed choices inside group": ["组内包含不同选择", "اختيارات مختلفة داخل المجموعة"],
  "Show individual directories": ["显示单个目录", "عرض المجلدات الفردية"],
  "AI suggestion": ["AI 建议", "اقتراح بالذكاء الاصطناعي"],
  "Resolving…": ["正在解析…", "جارٍ الحل…"],
  "AI fallback for unmatched folders": [
    "未匹配文件夹启用 AI 回退",
    "استخدام الذكاء الاصطناعي للمجلدات غير المطابقة",
  ],
  "Change AI folder matching fallback?": [
    "更改 AI 文件夹匹配回退？",
    "تغيير مساعدة الذكاء الاصطناعي لمطابقة المجلدات؟",
  ],
  "Wait for the current save to finish.": ["请等待当前保存完成。", "انتظر حتى يكتمل الحفظ الحالي."],
  "When enabled, Smart resolve asks your external memory model about folders that local rules cannot match, sending folder paths and git remotes only.":
    [
      "启用后，智能解析会向外部记忆模型询问本地规则无法匹配的文件夹，仅发送文件夹路径和 Git 远程地址。",
      "عند التفعيل، يسأل الحلّ الذكي نموذج الذاكرة الخارجي عن المجلدات التي تعذّر مطابقتها محلياً، مع إرسال مسارات المجلدات وعناوين Git البعيدة فقط.",
    ],
  "AI fallback enabled for unmatched folders in Smart resolve.": [
    "已为智能解析中的未匹配文件夹启用 AI 回退。",
    "تم تفعيل مساعدة الذكاء الاصطناعي للمجلدات غير المطابقة في الحلّ الذكي.",
  ],
  "AI fallback disabled for Smart resolve.": [
    "已禁用智能解析中的 AI 回退。",
    "تم تعطيل مساعدة الذكاء الاصطناعي في الحلّ الذكي.",
  ],
  "AI fallback setting could not be saved. Try again.": [
    "无法保存 AI 回退设置。请重试。",
    "تعذّر حفظ إعداد مساعدة الذكاء الاصطناعي. حاول مجدداً.",
  ],
  "AI fallback needs an external memory model in Settings. Local rules and manual choices are ready below.":
    [
      "AI 回退需要在设置中配置外部记忆模型。下方仍可使用本地规则和手动选择。",
      "تتطلب مساعدة الذكاء الاصطناعي إعداد نموذج ذاكرة خارجي في الإعدادات. القواعد المحلية والاختيارات اليدوية جاهزة أدناه.",
    ],
  "AI fallback could not run. Local rules and manual choices are ready below.": [
    "AI 回退未能运行。下方仍可使用本地规则和手动选择。",
    "تعذّر تشغيل مساعدة الذكاء الاصطناعي. القواعد المحلية والاختيارات اليدوية جاهزة أدناه.",
  ],
  "Target groups": ["个目标分组", "مجموعات مستهدفة"],
  Maps: ["映射数", "الخرائط"],
  Folder: ["文件夹", "المجلد"],
  "Ignored directories": ["已忽略的目录", "المجلدات المتجاهَلة"],
  "Ignored directories stay unimported and leave the unresolved counts.": [
    "已忽略的目录保持未导入，并且不计入未解析数量。",
    "تبقى المجلدات المتجاهَلة دون استيراد، ولا تُحسب ضمن الأعداد غير المحلولة.",
  ],
  "They apply to the next import or backfill run. No sessions were imported.": [
    "它们将在下一次导入或回填时生效。未导入任何会话。",
    "تسري في عملية الاستيراد أو الاستكمال التالية. لم تُستورد أي جلسات.",
  ],
  "Keep a map after its sessions import. Every import checks the map before it skips a session, so removing a map makes its sessions unresolved again on the next run.":
    [
      "会话导入后请保留映射。每次导入在跳过会话之前都会先检查映射，因此删除映射会使其会话在下次运行时重新变为未解析。",
      "احتفظ بالخريطة بعد استيراد جلساتها. يفحص كل استيراد الخريطة قبل أن يتجاوز جلسة، لذا فإن حذف الخريطة يجعل جلساتها غير محلولة مجدداً في التشغيل التالي.",
    ],
  "Save removals": ["保存删除", "حفظ عمليات الحذف"],
  "Save removals?": ["保存删除？", "حفظ عمليات الحذف؟"],
  maps: ["个映射", "خرائط"],
  "1 map": ["1 个映射", "خريطة واحدة"],
  "{count} maps": ["{count} 个映射", "{count} خرائط"],
  "Settings changed elsewhere. Check the list and try again.": [
    "设置已在其他位置更改。请检查列表后再试。",
    "تغيّرت الإعدادات في مكان آخر. راجع القائمة، ثم حاول مجدداً.",
  ],
  "Settings changed elsewhere and could not be refreshed. Refresh the list, then try again.": [
    "设置已在其他位置更改，且无法刷新。请刷新列表后再试。",
    "تغيّرت الإعدادات في مكان آخر وتعذّر تحديثها. حدّث القائمة، ثم حاول مجدداً.",
  ],
  "Saved. Removed maps stop applying at the next import or backfill run.": [
    "已保存。删除的映射将从下一次导入或回填起不再生效。",
    "تم الحفظ. تتوقف الخرائط المحذوفة عن السريان في عملية الاستيراد أو الاستكمال التالية.",
  ],
  "Removals could not be saved. Try again.": [
    "无法保存删除。请重试。",
    "تعذّر حفظ عمليات الحذف. حاول مجدداً.",
  ],
  "Ignored. The directory stays unimported.": [
    "已忽略。该目录保持未导入。",
    "تم التجاهل. يبقى المجلد دون استيراد.",
  ],
  "The directory could not be ignored. Try again.": [
    "无法忽略该目录。请重试。",
    "تعذّر تجاهل المجلد. حاول مجدداً.",
  ],
  "Restored. The directory shows again in each host list that reported it.": [
    "已恢复。该目录会重新出现在报告它的每个主机列表中。",
    "تمت الاستعادة. يظهر المجلد مجدداً في قائمة كل مضيف أبلغ عنه.",
  ],
  "The directory could not be restored. Try again.": [
    "无法恢复该目录。请重试。",
    "تعذّرت استعادة المجلد. حاول مجدداً.",
  ],
  "Ignore this folder?": ["忽略此文件夹？", "أتجاهل هذا المجلد؟"],
  "The folder stays unimported and leaves the unresolved counts.": [
    "该文件夹保持未导入，并且不计入未解析数量。",
    "يظل المجلد دون استيراد ولا يُحسب ضمن الأعداد غير المحلولة.",
  ],
  "Restore this folder?": ["恢复此文件夹？", "أستعيد هذا المجلد؟"],
  "The folder shows again in each host list that reported it.": [
    "该文件夹会重新出现在报告它的每个主机列表中。",
    "يظهر المجلد مجدداً في قائمة كل مضيف أبلغ عنه.",
  ],
  "Saved, but the list could not be refreshed. Refresh the list without saving again.": [
    "已保存，但无法刷新列表。请刷新列表，无需再次保存。",
    "تم الحفظ، لكن تعذّر تحديث القائمة. حدّث القائمة دون الحفظ مجدداً.",
  ],
  "Review directory maps": ["检查目录映射", "مراجعة خرائط المجلدات"],
  "Proposed maps": ["建议映射数", "عدد الخرائط المقترحة"],
  Sessions: ["会话数", "عدد الجلسات"],
  Confirm: ["确认", "تأكيد"],
  "Saving…": ["正在保存…", "جارٍ الحفظ…"],
  "Settings refreshed. No maps were saved.": [
    "设置已刷新。未保存任何映射。",
    "حُدّثت الإعدادات. لم تُحفظ أي خرائط.",
  ],
  "Settings could not be refreshed. Try Refresh list again.": [
    "无法刷新设置。请再次点击刷新列表。",
    "تعذّر تحديث الإعدادات. حاول تحديث القائمة مجدداً.",
  ],
  "Maps could not be saved. Review the targets and confirm again.": [
    "无法保存映射。请检查目标后再次确认。",
    "تعذّر حفظ الخرائط. راجع المجلدات المستهدفة، ثم أكّد مجدداً.",
  ],
  "Settings changed elsewhere. Review these maps and confirm again.": [
    "设置已在其他位置更改。请检查这些映射后再次确认。",
    "تغيّرت الإعدادات في مكان آخر. راجع هذه الخرائط، ثم أكّد مجدداً.",
  ],
  "Settings changed elsewhere and could not be refreshed. Refresh the list before confirming again.":
    [
      "设置已在其他位置更改，且无法刷新。请刷新列表后再次确认。",
      "تغيّرت الإعدادات في مكان آخر وتعذّر تحديثها. حدّث القائمة قبل التأكيد مجدداً.",
    ],
  "Maps were saved, but the list could not be refreshed. Refresh the list without saving again.": [
    "映射已保存，但无法刷新列表。请刷新列表，无需再次保存。",
    "حُفظت الخرائط، لكن تعذّر تحديث القائمة. حدّث القائمة دون الحفظ مجدداً.",
  ],
  "No model was recorded for these attempts. This happens with records written by older OMMS versions, and when an attempt stops before a model is chosen.":
    [
      "这些尝试没有记录模型。旧版 OMMS 写入的记录，以及在选定模型之前就停止的尝试，会出现这种情况。",
      "لم يُسجَّل نموذج لهذه المحاولات. يحدث ذلك في السجلات التي كتبتها إصدارات أقدم من OMMS، وعندما تتوقف المحاولة قبل اختيار نموذج.",
    ],
  "These sessions cannot be mapped.": ["这些会话无法映射。", "لا يمكن ربط هذه الجلسات."],
  unresolved: ["未解析", "غير محلول"],
  "Use this profile": ["使用此画像", "استخدام هذا الملف الشخصي"],
  "Use this profile for every folder?": [
    "在所有文件夹中使用此画像？",
    "استخدام هذا الملف الشخصي في كل المجلدات؟",
  ],
  "Used for": ["用途", "الاستخدام"],
  Workflows: ["工作流", "سير العمل"],
  // Memory card
  Memory: ["记忆", "الذاكرة"],
  Setting: ["设置", "الإعداد"],
  Value: ["数值", "القيمة"],
  Default: ["默认值", "القيمة الافتراضية"],
  Unit: ["单位", "الوحدة"],
  Affects: ["影响", "التأثير"],
  Results: ["条结果", "نتائج"],
  Bytes: ["字节", "بايت"],
  "Approximate tokens": ["约计令牌", "رموز تقريبية"],
  "Maximum memory search results. Manual searches can request fewer; prompt retrieval uses this ceiling.":
    [
      "记忆搜索结果的最大数量。手动搜索可以请求更少；提示词检索使用此上限。",
      "الحد الأقصى لنتائج بحث الذاكرة. يمكن للبحث اليدوي طلب عدد أقل؛ ويستخدم استرجاع الطلب هذا السقف.",
    ],
  "Conversation input sent to the memory-summary model through the shared capture pipeline. Smaller values can omit conversation text.":
    [
      "通过共享捕获管道发送给记忆摘要模型的对话输入。数值较小时可能省略部分对话文本。",
      "مدخلات المحادثة التي تُرسل إلى نموذج تلخيص الذاكرة عبر مسار الالتقاط المشترك. القيم الأصغر قد تحذف نصاً من المحادثة.",
    ],
  "OpenCode profile-learning input. Smaller values can omit prompts from that input. This control does not limit the other hosts' profile input.":
    [
      "OpenCode 画像学习的输入。数值较小时可能从该输入中省略部分提示词。此设置不限制其他主机的画像输入。",
      "مدخلات تعلّم الملف الشخصي في OpenCode. القيم الأصغر قد تحذف مطالبات من هذه المدخلات. لا يقيّد هذا الإعداد مدخلات الملف الشخصي في المضيفات الأخرى.",
    ],
  "Automatic memory context, including profile text and formatting, added to agent requests across all hosts. Smaller values can show fewer or shorter memories.":
    [
      "自动加入各主机代理请求的记忆上下文，包括画像文本和格式化内容。数值较小时会显示更少或更短的记忆。",
      "سياق الذاكرة المُضاف تلقائياً إلى طلبات الوكيل في كل المضيفات، بما في ذلك نص الملف الشخصي والتنسيق. القيم الأصغر قد تعرض ذكريات أقل أو أقصر.",
    ],
  "Enter a positive whole number.": ["请输入正整数。", "أدخل رقماً صحيحاً موجباً."],
  "Enter a whole number from 16,384 to 16,777,216.": [
    "请输入 16,384 到 16,777,216 之间的整数。",
    "أدخل رقماً صحيحاً من 16,384 إلى 16,777,216.",
  ],
  "Enter a whole number from 1,024 to 16,777,216.": [
    "请输入 1,024 到 16,777,216 之间的整数。",
    "أدخل رقماً صحيحاً من 1,024 إلى 16,777,216.",
  ],
  "Enter a whole number from 256 to 65,536.": [
    "请输入 256 到 65,536 之间的整数。",
    "أدخل رقماً صحيحاً من 256 إلى 65,536.",
  ],
  "Byte limits count UTF-8 bytes.": [
    "字节限制按 UTF-8 字节计数。",
    "تُحتسب حدود البايت بوحدات بايت UTF-8.",
  ],
  "Approximate tokens are estimated as ceil(UTF-8 bytes / 4). A provider can count more or fewer tokens for the same text.":
    [
      "约计令牌按 ceil(UTF-8 字节数 / 4) 估算。同一文本，提供商统计的令牌数可能更多或更少。",
      "تُقدَّر الرموز التقريبية بالصيغة ceil(بايتات UTF-8 / 4). قد يحسب المزوّد للنص نفسه رموزاً أكثر أو أقل.",
    ],
  "These controls do not delete stored data, set a spending limit, limit model replies, or control Graphify output.":
    [
      "这些设置不会删除已存储的数据、设定消费限额、限制模型回复，也不会控制 Graphify 输出。",
      "لا تحذف هذه الإعدادات البيانات المخزنة، ولا تضع حد إنفاق، ولا تحدّ من ردود النموذج، ولا تتحكم في خرج Graphify.",
    ],
  "Edit ~/.config/omms/omms.jsonc directly to set these limits without the web UI.": [
    "也可以直接编辑 ~/.config/omms/omms.jsonc 来设置这些限制，无需网页界面。",
    "عدّل الملف ~/.config/omms/omms.jsonc مباشرة لضبط هذه الحدود دون واجهة الويب.",
  ],
  "Save memory limits": ["保存记忆限制", "حفظ حدود الذاكرة"],
  "Save memory limits?": ["保存记忆限制？", "حفظ حدود الذاكرة؟"],
  "Reset to default?": ["恢复默认值？", "الإعادة إلى الافتراضي؟"],
  "Saved. New memory operations use these limits.": [
    "已保存。新的记忆操作将使用这些限制。",
    "تم الحفظ. ستستخدم عمليات الذاكرة الجديدة هذه الحدود.",
  ],
  "Invalid setting": ["无效的设置", "إعداد غير صالح"],
  "Config changed. Reload settings and save again.": [
    "设置文件已更改。请重新加载设置后再次保存。",
    "تغيّر ملف الإعدادات. أعد تحميل الإعدادات ثم احفظ مجدداً.",
  ],
  "The memory settings could not be loaded. Reload the page to try again.": [
    "无法加载记忆设置。请重新加载页面重试。",
    "تعذّر تحميل إعدادات الذاكرة. أعد تحميل الصفحة للمحاولة مجدداً.",
  ],
  "The memory settings could not be saved.": ["无法保存记忆设置。", "تعذّر حفظ إعدادات الذاكرة."],
  "Effective value": ["生效值", "القيمة السارية"],
  project: ["项目", "المشروع"],
  "The project value stays in force. Saving edits the global file only.": [
    "项目值仍然生效。保存只修改全局文件。",
    "تبقى قيمة المشروع سارية، والحفظ يعدّل الملف العام فقط.",
  ],
  "Similarity score": ["相似度分数", "درجة التشابه"],
  "Enter a number from 0 to 1.": ["请输入 0 到 1 之间的数字。", "أدخل رقماً من 0 إلى 1."],
  "Lowest score a memory needs to be returned by search. Lower values return more memories, including less relevant ones. Higher values can return none. The default depends on the embedder.":
    [
      "记忆被搜索返回所需的最低分数。较低的值会返回更多记忆，包括相关性较低的；较高的值可能一条也不返回。默认值取决于嵌入模型。",
      "أدنى درجة تحتاجها الذاكرة لتُعاد في نتائج البحث. القيم الأدنى تعيد ذكريات أكثر بمن فيها الأقل صلة، والقيم الأعلى قد لا تعيد شيئاً. تعتمد القيمة الافتراضية على نموذج التضمين.",
    ],
  "Reset to default": ["恢复默认", "إعادة إلى الافتراضي"],
  "Differs from default": ["与默认值不同", "يختلف عن الافتراضي"],
  "Keyword matching": ["关键词匹配", "مطابقة الكلمات"],
  "Save keyword matching?": ["保存关键词匹配设置？", "حفظ إعدادات مطابقة الكلمات؟"],
  "Search finds memories by meaning and by exact words from your prompt.": [
    "搜索按含义和提示中的确切词语查找记忆。",
    "يجد البحث الذكريات بالمعنى وبالكلمات الدقيقة من مطالبتك.",
  ],
  "Word matching mode": ["词语匹配模式", "وضع مطابقة الكلمات"],
  "Boost (default)": ["加分（默认）", "تعزيز (افتراضي)"],
  "Rank fusion (experimental)": ["排名融合（实验性）", "دمج الترتيب (تجريبي)"],
  "Boost adds a small score bonus to memories that contain a word of your prompt.": [
    "加分会给包含提示中某个词的记忆增加少量分数。",
    "يضيف التعزيز مكافأة صغيرة في الدرجة للذكريات التي تحتوي على كلمة من مطالبتك.",
  ],
  "Rank fusion merges a list by meaning and a list by words. A memory that contains a word of your prompt can be returned even when its meaning score is below the similarity threshold. Experimental: it has not been shown to find more relevant memories.":
    [
      "排名融合会合并按含义排序的列表和按词语排序的列表。即使含义得分低于相似度阈值，包含提示中某个词的记忆也可能被返回。实验性：尚未证明能找到更多相关记忆。",
      "يدمج دمج الترتيب قائمة بالمعنى وقائمة بالكلمات. قد تُعاد ذاكرة تحتوي على كلمة من مطالبتك حتى لو كانت درجة المعنى أقل من حد التشابه. تجريبي: لم يثبت أنه يجد ذكريات أكثر صلة.",
    ],
  "Rank fusion is not used while the reranker is on. Search uses the boost.": [
    "重排序器开启时不使用排名融合，搜索使用加分模式。",
    "لا يُستخدم دمج الترتيب أثناء تشغيل معيد الترتيب. يستخدم البحث التعزيز.",
  ],
  "A project file can override this setting. This page edits the global value.": [
    "项目文件可以覆盖此设置。此页面编辑全局值。",
    "يمكن لملف المشروع تجاوز هذا الإعداد. تعدّل هذه الصفحة القيمة العامة.",
  ],
  "Saved. New searches use this mode.": [
    "已保存。新的搜索将使用此模式。",
    "تم الحفظ. تستخدم عمليات البحث الجديدة هذا الوضع.",
  ],
  "The keyword matching setting could not be saved. Reload the page to try again.": [
    "无法保存关键词匹配设置。请重新加载页面后重试。",
    "تعذّر حفظ إعداد مطابقة الكلمات. أعد تحميل الصفحة للمحاولة مرة أخرى.",
  ],
  "The keyword matching setting could not be loaded. Reload the page to try again.": [
    "无法加载关键词匹配设置。请重新加载页面后重试。",
    "تعذّر تحميل إعداد مطابقة الكلمات. أعد تحميل الصفحة للمحاولة مرة أخرى.",
  ],
  Reranker: ["重排序器", "إعادة الترتيب"],
  "Save the reranker settings?": ["保存重排序器设置？", "حفظ إعدادات معيد الترتيب؟"],
  "Use a reranker": ["使用重排序器", "استخدم معيد الترتيب"],
  Key: ["密钥", "المفتاح"],
  Timeout: ["超时", "مهلة الانتهاء"],
  "Search is unchanged while the switch is off.": [
    "开关关闭时，搜索行为保持不变。",
    "يظل البحث دون تغيير أثناء إيقاف المفتاح.",
  ],
  "The reranker reorders the best memory search results with your reranker server and keeps the top results.":
    [
      "重排序器使用您的重排序服务器对最佳记忆搜索结果重新排序，并保留最靠前的结果。",
      "يعيد معيد الترتيب ترتيب أفضل نتائج بحث الذاكرة عبر خادم إعادة الترتيب لديك ويحتفظ بالنتائج العليا.",
    ],
  "The reranker sends the prompt and the text of candidate memories to the server URL. A server on the same machine is recommended.":
    [
      "重排序器会将提示和候选记忆的文本发送到该服务器 URL。建议使用同一台机器上的服务器。",
      "يرسل معيد الترتيب المطالبة ونص الذكريات المرشحة إلى عنوان URL للخادم. يُنصح بخادم على الجهاز نفسه.",
    ],
  "This URL is not on this machine: memory text leaves this machine.": [
    "此 URL 不在本机上：记忆文本将离开本机。",
    "هذا العنوان ليس على هذا الجهاز: نص الذاكرة يغادر جهازك.",
  ],
  "A project file cannot change these settings. The reranker settings are global only.": [
    "项目文件无法更改这些设置。重排序器设置仅限全局。",
    "لا يمكن لملف المشروع تغيير هذه الإعدادات. إعدادات معيد الترتيب عامة فقط.",
  ],
  "OpenCode waits up to 5 seconds for memories before it sends your prompt. The default, 4000 milliseconds, finishes in time. Over 5000, OpenCode can send your prompt without memories.":
    [
      "OpenCode 在发送你的提示前最多等待 5 秒获取记忆。默认值 4000 毫秒可以及时完成。超过 5000 时，OpenCode 可能在没有记忆的情况下发送你的提示。",
      "ينتظر OpenCode حتى 5 ثوانٍ للحصول على الذكريات قبل أن يرسل مطالبتك. القيمة الافتراضية، 4000 ملّي ثانية، تنتهي في الوقت المناسب. فوق 5000 قد يرسل OpenCode مطالبتك دون ذكريات.",
    ],
  "Enter the server URL and model before turning the reranker on.": [
    "打开重排序器前，请先填写服务器 URL 和模型。",
    "أدخل عنوان URL للخادم والنموذج قبل تشغيل معيد الترتيب.",
  ],
  "The key must be an env:// or file:// reference, or left empty.": [
    "密钥必须是 env:// 或 file:// 引用，或留空。",
    "يجب أن يكون المفتاح مرجع env:// أو file://، أو يُترك فارغاً.",
  ],
  "Enter a whole number from 500 to 30,000.": [
    "请输入 500 到 30,000 之间的整数。",
    "أدخل رقماً صحيحاً من 500 إلى 30,000.",
  ],
  "Optional env:// or file:// key reference.": [
    "可选的 env:// 或 file:// 密钥引用。",
    "مرجع مفتاح env:// أو file:// اختياري.",
  ],
  milliseconds: ["毫秒", "ميلي ثانية"],
  Save: ["保存", "حفظ"],
  "Saved. New searches use these settings.": [
    "已保存。新的搜索将使用这些设置。",
    "تم الحفظ. ستستخدم عمليات البحث الجديدة هذه الإعدادات.",
  ],
  "The reranker settings could not be saved. Reload the page to try again.": [
    "无法保存重排序器设置。请重新加载页面重试。",
    "تعذّر حفظ إعدادات معيد الترتيب. أعد تحميل الصفحة للمحاولة مجدداً.",
  ],
  "The reranker settings could not be loaded. Reload the page to try again.": [
    "无法加载重排序器设置。请重新加载页面重试。",
    "تعذّر تحميل إعدادات معيد الترتيب. أعد تحميل الصفحة للمحاولة مجدداً.",
  ],
  "Test passed.": ["测试通过。", "نجح الاختبار."],
  "Test failed:": ["测试失败：", "فشل الاختبار:"],
  "Change icon": ["更换图标", "تغيير الأيقونة"],
  "Check again": ["再次检查", "تحقق مرة أخرى"],
  "Choose a host to see its history import, sessions and settings.": [
    "选择一个宿主，查看其历史导入、会话和设置。",
    "اختر مضيفاً لعرض استيراد سجله وجلساته وإعداداته.",
  ],
  "Choose icon": ["选择图标", "اختر أيقونة"],
  "Every avatar is shown at the same size. Images are cropped to a square.": [
    "所有头像大小一致。图片会被裁剪为正方形。",
    "تظهر كل الصور الرمزية بالحجم نفسه. تُقصّ الصور إلى مربع.",
  ],
  "Every host": ["所有宿主", "كل المضيفين"],
  "Fix the service named here, then press Check again.": [
    "请修复此处所列的服务，然后点击“再次检查”。",
    "أصلح الخدمة المذكورة هنا، ثم اضغط «تحقق مرة أخرى».",
  ],
  "How many memories a search returns": [
    "一次搜索返回多少条记忆",
    "عدد الذكريات التي يعيدها البحث",
  ],
  "How to set up": ["如何设置", "كيفية الإعداد"],
  "Ignore all": ["全部忽略", "تجاهل الكل"],
  "Memory injection": ["记忆注入", "حقن الذاكرة"],
  "Inject memories with the first message": [
    "随第一条消息注入记忆",
    "حقن الذكريات مع الرسالة الأولى",
  ],
  "Added once, with the first message of a new session. Nothing is added when a new session opens. OMMS searches the query below and adds only matching memories.":
    [
      "仅随新会话的第一条消息添加一次。新会话打开时不会添加任何内容。OMMS 会用下面的查询进行搜索，只添加匹配的记忆。",
      "تُضاف مرة واحدة مع أول رسالة في جلسة جديدة. لا يُضاف شيء عند فتح جلسة جديدة. يبحث OMMS بالاستعلام أدناه ويضيف الذكريات المطابقة فقط.",
    ],
  "Memories are added at these moments:": [
    "记忆会在这些时刻添加：",
    "تُضاف الذكريات في هذه اللحظات:",
  ],
  "With every message: the memories that match that message. On by default. chatMessage.enabled in the config file turns it off, and the first-message and subagent options with it.":
    [
      "随每条消息：与该消息匹配的记忆。默认开启。配置文件中的 chatMessage.enabled 可将其关闭，第一条消息和子代理选项也会随之关闭。",
      "مع كل رسالة: الذكريات المطابقة لتلك الرسالة. مفعّلة افتراضيًا. يوقفها chatMessage.enabled في ملف الإعدادات، وتتوقف معها خيارات الرسالة الأولى والوكلاء الفرعيين.",
    ],
  "With the first message of a new session: the memories that match the query below. Needs the first switch.":
    [
      "随新会话的第一条消息：与下面查询匹配的记忆。需要打开第一个开关。",
      "مع أول رسالة في جلسة جديدة: الذكريات المطابقة للاستعلام أدناه. تتطلب المفتاح الأول.",
    ],
  "For a subagent: the memories that match its task. Claude Code adds them once, when the subagent starts. OpenCode V2 and Pi add them with each prompt the subagent gets. Needs the Subagent memory switch.":
    [
      "对于子代理：与其任务匹配的记忆。Claude Code 在子代理启动时添加一次。OpenCode V2 和 Pi 在子代理收到的每条提示时添加。需要打开“子代理记忆”开关。",
      "للوكيل الفرعي: الذكريات المطابقة لمهمته. يضيفها Claude Code مرة واحدة عند بدء الوكيل. ويضيفها OpenCode V2 وPi مع كل طلب يتلقاه الوكيل. يتطلب مفتاح ذاكرة الوكلاء الفرعيين.",
    ],
  "After a compaction or resume: the memories that session captured. Needs the Restore switch.": [
    "压缩或恢复之后：该会话捕获的记忆。需要打开“还原”开关。",
    "بعد الضغط أو الاستئناف: الذكريات التي التقطتها تلك الجلسة. تتطلب مفتاح الاستعادة.",
  ],
  "Nothing is added when a new session opens.": [
    "新会话打开时不会添加任何内容。",
    "لا يُضاف شيء عند فتح جلسة جديدة.",
  ],
  "Claude Code can add memories when a session opens. Pi and OpenCode V2 cannot. To keep every host the same, OMMS adds them with the first message on every host.":
    [
      "Claude Code 可以在会话打开时添加记忆，Pi 和 OpenCode V2 不能。为了让所有宿主保持一致，OMMS 在所有宿主上都随第一条消息添加记忆。",
      "يمكن لـ Claude Code إضافة الذكريات عند فتح الجلسة، ولا يمكن ذلك لـ Pi وOpenCode V2. للإبقاء على جميع المضيفين متطابقين، يضيف OMMS الذكريات مع الرسالة الأولى على كل مضيف.",
    ],
  "Added when a session resumes or compacts. Restores the memories that session captured.": [
    "会话恢复或压缩时添加。还原该会话捕获的记忆。",
    "تُضاف عند استئناف الجلسة أو ضغطها. تستعيد الذكريات التي التقطتها تلك الجلسة.",
  ],
  "First-message search query": ["第一条消息的搜索查询", "استعلام البحث للرسالة الأولى"],
  "Sets how OMMS adds memories to the context the model sees.": [
    "设置 OMMS 如何将记忆添加到模型的上下文中。",
    "يحدد كيفية إضافة OMMS للذكريات إلى سياق النموذج.",
  ],
  "Subagent memory": ["子代理记忆", "ذاكرة الوكلاء الفرعيين"],
  "Subagents get memories that match their task. Claude Code adds them once, at start. OpenCode V2 and Pi add them with each subagent prompt. No rows are shown for them.":
    [
      "子代理会获得与其任务匹配的记忆。Claude Code 在启动时添加一次。OpenCode V2 和 Pi 在每条子代理提示时添加。不会为它们显示记忆行。",
      "يحصل الوكلاء الفرعيون على الذكريات المطابقة لمهمتهم. يضيفها Claude Code مرة واحدة عند البدء. ويضيفها OpenCode V2 وPi مع كل طلب للوكيل الفرعي. لا تُعرض لهم أي صفوف.",
    ],
  "Restore memories after compaction or resume": [
    "压缩或恢复后还原记忆",
    "استعادة الذكريات بعد الضغط أو الاستئناف",
  ],
  "Most memories to restore": ["最多还原的记忆数", "أقصى عدد من الذكريات للاستعادة"],
  "Applies to OpenCode V2, Pi and Claude Code. On Pi, a subagent gets memory only when its agent maps the OMMS extension in om-pi-subagents. Turn it on in /omps-settings, Agent capabilities, Memory.":
    [
      "适用于 OpenCode V2、Pi 和 Claude Code。在 Pi 上，只有当子代理的 agent 在 om-pi-subagents 中映射了 OMMS 扩展时，子代理才会获得记忆。请在 /omps-settings 的 Agent capabilities 中打开 Memory。",
      "ينطبق على OpenCode V2 وPi وClaude Code. على Pi لا يحصل الوكيل الفرعي على الذكريات إلا إذا ربط وكيله امتداد OMMS في om-pi-subagents. فعّل ذلك من /omps-settings ثم Agent capabilities ثم Memory.",
    ],
  "A project config can turn the first-message and subagent options off. It can turn restore on or off.":
    [
      "项目配置只能关闭第一条消息和子代理选项，但可以开启或关闭还原。",
      "يمكن لإعدادات المشروع إيقاف خياري الرسالة الأولى والوكلاء الفرعيين فقط، ويمكنها تشغيل الاستعادة أو إيقافها.",
    ],
  "Saved. The next session uses these options.": [
    "已保存。下一个会话将使用这些选项。",
    "تم الحفظ. ستستخدم الجلسة التالية هذه الخيارات.",
  ],
  "Save memory injection?": ["保存记忆注入设置？", "حفظ إعدادات حقن الذاكرة؟"],
  "The memory injection settings could not be loaded. Reload the page to try again.": [
    "无法加载记忆注入设置。请重新加载页面后重试。",
    "تعذّر تحميل إعدادات حقن الذاكرة. أعد تحميل الصفحة للمحاولة مرة أخرى.",
  ],
  "First message {opening} · Subagents {subagent} · Restore {restore}": [
    "第一条消息 {opening} · 子代理 {subagent} · 还原 {restore}",
    "الرسالة الأولى {opening} · الوكلاء الفرعيون {subagent} · الاستعادة {restore}",
  ],
  "Invalid openingContext setting": ["openingContext 设置无效", "إعداد openingContext غير صالح"],
  "Invalid subagentMemory setting": ["subagentMemory 设置无效", "إعداد subagentMemory غير صالح"],
  "Invalid compaction.enabled setting": [
    "compaction.enabled 设置无效",
    "إعداد compaction.enabled غير صالح",
  ],
  "Invalid compaction.memoryLimit setting: accepted positive safe integers": [
    "compaction.memoryLimit 设置无效：只接受正整数",
    "إعداد compaction.memoryLimit غير صالح: يُقبل عدد صحيح موجب فقط",
  ],
  "openingContextQuery must be text of 500 characters or fewer": [
    "openingContextQuery 必须是不超过 500 个字符的文本",
    "يجب أن يكون openingContextQuery نصاً لا يزيد عن 500 حرف",
  ],
  "Import all hosts": ["导入所有宿主", "استيراد كل المضيفين"],
  "Import progress": ["导入进度", "تقدم الاستيراد"],
  "Running · history imported {date}": [
    "运行中 · 历史已导入 {date}",
    "قيد التشغيل · استُورد السجل {date}",
  ],
  "Running · history imported {date} · last saved {when}": [
    "运行中 · 历史已导入 {date} · 上次保存 {when}",
    "قيد التشغيل · استُورد السجل {date} · آخر حفظ {when}",
  ],
  "Running · last saved {when}": ["运行中 · 上次保存 {when}", "قيد التشغيل · آخر حفظ {when}"],
  "today {time}": ["今天 {time}", "اليوم {time}"],
  "yesterday {time}": ["昨天 {time}", "أمس {time}"],
  "Importing makes model calls and can cost money.": [
    "导入会调用模型，可能产生费用。",
    "يجري الاستيراد اتصالات بالنموذج وقد يكلّف مالاً.",
  ],
  "Importing · {percent}%": ["正在导入 · {percent}%", "جارٍ الاستيراد · {percent}%"],
  "Memories are not being saved.": ["记忆当前无法保存。", "لا يتم حفظ الذكريات حالياً."],
  "Memories not saved": ["记忆未保存", "الذكريات غير محفوظة"],
  "Memory views": ["记忆视图", "عروض الذاكرة"],
  "Mode: {mode}": ["模式：{mode}", "الوضع: {mode}"],
  "No icon matches.": ["没有匹配的图标。", "لا توجد أيقونة مطابقة."],
  "Not set up": ["未设置", "غير مُعد"],
  "Automatic import is on. Nothing was waiting before {date}. Use Sessions below for newer chats.":
    [
      "自动导入已开启。在 {date} 之前没有待导入的内容。更新的聊天请使用下方的“会话”。",
      "الاستيراد التلقائي قيد التشغيل. لم يكن هناك ما ينتظر قبل {date}. استخدم «الجلسات» أدناه للمحادثات الأحدث.",
    ],
  "Automatic import is on. Nothing is waiting.": [
    "自动导入已开启。没有待导入的内容。",
    "الاستيراد التلقائي قيد التشغيل. لا يوجد ما ينتظر.",
  ],
  "OMMS did not find this host's chat history on this computer. Install the host and use it once, then reload this page.":
    [
      "OMMS 在这台电脑上没有找到该宿主的聊天记录。请安装该宿主并使用一次，然后重新加载此页面。",
      "لم يعثر OMMS على سجل محادثات هذا المضيف على هذا الحاسوب. ثبّت المضيف واستخدمه مرة واحدة، ثم أعد تحميل هذه الصفحة.",
    ],
  Off: ["关", "متوقف"],
  On: ["开", "قيد التشغيل"],
  "On · {model}": ["开 · {model}", "قيد التشغيل · {model}"],
  "PNG, JPEG, WebP or GIF, up to 20 MB.": [
    "PNG、JPEG、WebP 或 GIF，最大 20 MB。",
    "PNG أو JPEG أو WebP أو GIF، حتى 20 ميغابايت.",
  ],
  "Paused · {pending} pending": [
    "已暂停 · 待处理 {pending}",
    "متوقف مؤقتاً · {pending} قيد الانتظار",
  ],
  "Paused. Resume to continue.": [
    "已暂停。点击“恢复”继续。",
    "متوقف مؤقتاً. اضغط «استئناف» للمتابعة.",
  ],
  "Prompts waiting for profile learning, and re-analysis of old chats": [
    "等待画像学习的提示，以及旧聊天的重新分析",
    "مطالبات تنتظر تعلم الملف الشخصي، وإعادة تحليل المحادثات القديمة",
  ],
  "Results {results} · Similarity {similarity}": [
    "结果数 {results} · 相似度 {similarity}",
    "النتائج {results} · التشابه {similarity}",
  ],
  "Imports chats from {hosts}. It makes model calls and can cost money.": [
    "从 {hosts} 导入聊天。它会调用模型，可能产生费用。",
    "يستورد المحادثات من {hosts}. يجري اتصالات بالنموذج وقد يكلّف مالاً.",
  ],
  "Saved maps and ignored directories": [
    "已保存的映射和已忽略的目录",
    "الخرائط المحفوظة والمجلدات المتجاهلة",
  ],
  "Search icons": ["搜索图标", "ابحث عن أيقونة"],
  "Settings for every host": ["适用于所有宿主的设置", "إعدادات لكل المضيفين"],
  Shared: ["共享", "مشترك"],
  "Stopped · {pending} pending": ["已停止 · 待处理 {pending}", "متوقف · {pending} قيد الانتظار"],
  "Stopped: {error}": ["已停止：{error}", "توقف: {error}"],
  "These directories stay unimported and leave the unresolved counts.": [
    "这些目录保持未导入状态，并从未解析计数中移除。",
    "تبقى هذه المجلدات غير مستوردة وتخرج من أعداد غير المحلولة.",
  ],
  "These settings apply to every host. Open a row to change it.": [
    "这些设置适用于所有宿主。展开一行即可修改。",
    "تنطبق هذه الإعدادات على كل المضيفين. افتح صفاً لتغييره.",
  ],
  "This browser could not read the image.": [
    "此浏览器无法读取该图片。",
    "تعذّر على هذا المتصفح قراءة الصورة.",
  ],
  "This host is not set up on this machine.": [
    "此宿主尚未在这台机器上设置。",
    "لم يتم إعداد هذا المضيف على هذا الجهاز.",
  ],
  "This switch applies to every host. Automatic import makes model calls.": [
    "此开关适用于所有宿主。自动导入会调用模型。",
    "ينطبق هذا المفتاح على كل المضيفين. يجري الاستيراد التلقائي اتصالات بالنموذج.",
  ],
  "Upload image": ["上传图片", "رفع صورة"],
  "Use external API": ["使用外部 API", "استخدام واجهة API الخارجية"],
  "Use the external API?": ["使用外部 API？", "استخدام واجهة API الخارجية؟"],
  "{host} will use the external API model to import past chats. It can then run with no host open.":
    [
      "{host} 将使用外部 API 模型导入过去的对话。之后无需打开主机即可运行。",
      "سيستخدم {host} نموذج واجهة API الخارجية لاستيراد المحادثات السابقة. ويمكنه بعد ذلك العمل دون فتح المضيف.",
    ],
  "Pause automatic import?": ["暂停自动导入？", "إيقاف الاستيراد التلقائي مؤقتاً؟"],
  "Automatic import stops after the current exchange, and no automatic run starts until you resume it.":
    [
      "自动导入会在当前这轮交流后停止，在你恢复之前不会开始新的自动运行。",
      "يتوقف الاستيراد التلقائي بعد التبادل الحالي، ولا يبدأ أي تشغيل تلقائي حتى تستأنفه.",
    ],
  "Resume automatic import?": ["恢复自动导入？", "استئناف الاستيراد التلقائي؟"],
  "Automatic import starts again and makes model calls, which can cost money.": [
    "自动导入会再次开始并调用模型，可能会产生费用。",
    "يبدأ الاستيراد التلقائي من جديد ويستدعي النموذج، وقد يكلّف ذلك مالاً.",
  ],
  "Retry the import?": ["重试导入？", "إعادة محاولة الاستيراد؟"],
  "The import runs again, so it calls the model again and can cost money.": [
    "导入会再次运行，因此会再次调用模型，可能会产生费用。",
    "يعمل الاستيراد مرة أخرى، لذا يستدعي النموذج مرة أخرى وقد يكلّف ذلك مالاً.",
  ],
  settings: ["设置", "الإعدادات"],
  "{saved} saved · {ignored} ignored": [
    "已保存 {saved} · 已忽略 {ignored}",
    "{saved} محفوظة · {ignored} متجاهلة",
  ],
  "The image is larger than 20 MB.": ["图片超过 20 MB。", "الصورة أكبر من 20 ميغابايت."],
  "Only PNG, JPEG, WebP and GIF images are accepted.": [
    "仅接受 PNG、JPEG、WebP 和 GIF 图片。",
    "تُقبل صور PNG وJPEG وWebP وGIF فقط.",
  ],
  "Importing {done} / {total}.": [
    "正在导入 {done} / {total}。",
    "جارٍ الاستيراد {done} / {total}.",
  ],
  "Importing {done} / {total}. About {minutes} min left.": [
    "正在导入 {done} / {total}。约剩 {minutes} 分钟。",
    "جارٍ الاستيراد {done} / {total}. يتبقى نحو {minutes} دقيقة.",
  ],
  "Nothing is waiting to import.": ["没有待导入的内容。", "لا يوجد ما ينتظر الاستيراد."],
  "{pending} still waiting to import.": [
    "仍有 {pending} 条待导入。",
    "لا يزال {pending} بانتظار الاستيراد.",
  ],
  "Could not load the latest settings. Reload the page before you save again.": [
    "无法加载最新设置。请先重新加载页面，再保存。",
    "تعذّر تحميل أحدث الإعدادات. أعد تحميل الصفحة قبل الحفظ مرة أخرى.",
  ],
  "Learning settings": ["学习设置", "إعدادات التعلّم"],
  "Save learning settings?": ["保存学习设置？", "حفظ إعدادات التعلّم؟"],
  "Wait until the current save finishes.": ["请等当前保存完成。", "انتظر حتى ينتهي الحفظ الحالي."],
  "The settings have not loaded yet.": ["设置尚未加载。", "لم يتم تحميل الإعدادات بعد."],
  "Change a setting to turn on Save.": [
    "更改某项设置后才能保存。",
    "غيّر أحد الإعدادات لتفعيل الحفظ.",
  ],
  "There are no unsaved changes to cancel.": [
    "没有可取消的未保存更改。",
    "لا توجد تغييرات غير محفوظة لإلغائها.",
  ],
  "No learning setting is saved in the global config file, so every row shows its default.": [
    "全局配置文件中没有保存任何学习设置，所以每一行都显示默认值。",
    "لا يوجد إعداد تعلّم محفوظ في ملف الإعدادات العام، لذلك يعرض كل صف قيمته الافتراضية.",
  ],
  "These settings apply to every host. They are saved in the global config file.": [
    "这些设置适用于所有宿主，保存在全局配置文件中。",
    "تنطبق هذه الإعدادات على كل المضيفين وتُحفظ في ملف الإعدادات العام.",
  ],
  "Fixed. This is not a setting.": ["固定值，不是设置项。", "قيمة ثابتة وليست إعداداً."],
  "History entry": ["历史条目", "مدخل السجل"],
  "The text of each profile version that learning saves, with the host's display name.": [
    "学习保存的每个画像版本所带的文字，其中含宿主的显示名称。",
    "نص كل إصدار من الملف الشخصي يحفظه التعلّم، مع اسم المضيف المعروض.",
  ],
  "<Host> analysis of N prompts": ["<Host> 分析了 N 条提示", "تحليل <Host> لعدد N من المطالبات"],
  "When the host model fails": ["宿主模型失败时", "عند فشل نموذج المضيف"],
  "Learning tries the saved external API and shows a short notice.": [
    "学习会改用已保存的外部 API，并显示一条简短提示。",
    "يجرّب التعلّم واجهة API الخارجية المحفوظة ويعرض إشعاراً قصيراً.",
  ],
  "Use the external API and show a notice": [
    "使用外部 API 并显示提示",
    "استخدام واجهة API الخارجية وعرض إشعار",
  ],
  "Reply check": ["回复检查", "فحص الردود"],
  "Every model reply is checked against the profile format before it is merged.": [
    "每条模型回复在合并前都会按画像格式检查。",
    "يُفحص كل ردّ من النموذج وفق صيغة الملف الشخصي قبل دمجه.",
  ],
  "Save clash": ["保存冲突", "تعارض الحفظ"],
  "When the profile changes during a save, OMMS merges again without asking the model.": [
    "保存时画像发生变化，OMMS 会重新合并，不再询问模型。",
    "عندما يتغير الملف الشخصي أثناء الحفظ يعيد OMMS الدمج دون سؤال النموذج.",
  ],
  "3 tries, then wait 10 minutes": ["尝试 3 次，然后等待 10 分钟", "3 محاولات ثم انتظار 10 دقائق"],
  "Reset the learning settings?": ["重置学习设置？", "إعادة ضبط إعدادات التعلّم؟"],
  "This removes the six learning settings from the global config file. Every row goes back to its default.":
    [
      "这会从全局配置文件中移除这六项学习设置，每一行都会恢复默认值。",
      "يزيل هذا إعدادات التعلّم الستة من ملف الإعدادات العام، فيعود كل صف إلى قيمته الافتراضية.",
    ],
  "Saved. The next learning pass uses these settings.": [
    "已保存。下一次学习将使用这些设置。",
    "تم الحفظ. تستخدم جولة التعلّم التالية هذه الإعدادات.",
  ],
  "Reset. Every row shows its default.": [
    "已重置。每一行都显示默认值。",
    "تمت إعادة الضبط. يعرض كل صف قيمته الافتراضية.",
  ],
  "The learning settings could not be saved. Reload the page to try again.": [
    "无法保存学习设置。请重新加载页面后再试。",
    "تعذّر حفظ إعدادات التعلّم. أعد تحميل الصفحة وحاول مرة أخرى.",
  ],
  "The learning settings could not be reset. Reload the page to try again.": [
    "无法重置学习设置。请重新加载页面后再试。",
    "تعذّرت إعادة ضبط إعدادات التعلّم. أعد تحميل الصفحة وحاول مرة أخرى.",
  ],
  "The learning settings could not be loaded. Reload the page to try again.": [
    "无法加载学习设置。请重新加载页面后再试。",
    "تعذّر تحميل إعدادات التعلّم. أعد تحميل الصفحة وحاول مرة أخرى.",
  ],
  "Default settings": ["默认设置", "الإعدادات الافتراضية"],
  "Custom settings": ["自定义设置", "إعدادات مخصصة"],
  Suggest: ["建议", "اقتراح"],
  "Enter a number, or leave empty for no cutoff.": [
    "请输入一个数字，或留空以不设下限。",
    "أدخل رقماً، أو اتركه فارغاً لعدم وضع حد أدنى.",
  ],
  "When set, recall may inject no memories for a prompt if none reaches this score.": [
    "设置后，如果没有记忆达到此分数，召回可能不会为该提示注入任何记忆。",
    "عند الضبط، قد لا يحقن الاسترجاع أي ذكريات للمطالبة إذا لم تصل أي منها إلى هذه الدرجة.",
  ],
  "Checking sample scores…": ["正在检查示例分数…", "جارٍ فحص درجات العينات…"],
  "Lowest matching score": ["最低匹配分数", "أدنى درجة مطابقة"],
  "Highest non-matching score": ["最高非匹配分数", "أعلى درجة غير مطابقة"],
  "Suggested minimum score": ["建议最低分数", "أدنى درجة مقترحة"],
  "Use this value": ["使用此值", "استخدم هذه القيمة"],
  "This reranker does not separate the samples. Leave the minimum score empty for this reranker.": [
    "此重排序器未能区分这些示例。请将该重排序器的最低分数留空。",
    "لم يميّز معيد الترتيب هذا بين العينات. اترك أدنى درجة فارغة لهذا المعيد.",
  ],
  "Invalid rerankerMinScore setting: accepted a finite number": [
    "rerankerMinScore 设置无效：仅接受有限数字",
    "إعداد rerankerMinScore غير صالح: يُقبل رقم منتهٍ فقط",
  ],
  "Testing a pasted key requires Basic Auth on network hosts": [
    "在网络主机上测试粘贴的密钥需要启用基本身份验证",
    "يتطلب اختبار مفتاح ملصق تفعيل المصادقة الأساسية على مضيفات الشبكة",
  ],
  "Only this machine can test a reranker": [
    "只有本机可以测试重排序器",
    "يستطيع هذا الجهاز فقط اختبار معيد الترتيب",
  ],
  "A JSON body with the drafted reranker settings is required": [
    "需要包含重排序器草稿设置的 JSON 请求体",
    "مطلوب جسم JSON يحتوي على مسودة إعدادات معيد الترتيب",
  ],
  "Invalid rerankerApiUrl setting: accepted an http:// or https:// URL": [
    "rerankerApiUrl 设置无效：仅接受 http:// 或 https:// 网址",
    "إعداد rerankerApiUrl غير صالح: يُقبل عنوان http:// أو https:// فقط",
  ],
  "Invalid rerankerModel setting: accepted a non-empty string": [
    "rerankerModel 设置无效：仅接受非空字符串",
    "إعداد rerankerModel غير صالح: يُقبل نص غير فارغ فقط",
  ],
  "rerankerApiKeyValue must be a string": [
    "rerankerApiKeyValue 必须是字符串",
    "يجب أن يكون rerankerApiKeyValue نصاً",
  ],
  "rerankerApiKey must be an env:// or file:// reference": [
    "rerankerApiKey 必须是 env:// 或 file:// 引用",
    "يجب أن يكون rerankerApiKey مرجع env:// أو file://",
  ],
  "rerankerApiKey could not be resolved": ["无法解析 rerankerApiKey", "تعذّر تحليل rerankerApiKey"],
  "Invalid rerankerTimeoutMs setting: accepted integers from 500 to 30000": [
    "rerankerTimeoutMs 设置无效：仅接受 500 到 30000 之间的整数",
    "إعداد rerankerTimeoutMs غير صالح: تُقبل الأعداد الصحيحة من 500 إلى 30000",
  ],
  "Capture token usage": ["捕获令牌用量", "استهلاك رموز الالتقاط"],
  "The capture model reported no token usage.": [
    "捕获模型未报告任何令牌用量。",
    "لم يُبلّغ نموذج الالتقاط عن أي استهلاك للرموز.",
  ],
  Input: ["输入", "الإدخال"],
  Output: ["输出", "الإخراج"],
  "Cache read": ["缓存读取", "قراءة الذاكرة المخبأة"],
  "Cache write": ["缓存写入", "كتابة الذاكرة المخبأة"],
  Reported: ["已报告", "المُبلَّغ عنه"],
  "User preferences": ["用户偏好", "تفضيلات المستخدم"],
} as const;

export function translateSettings(message: string, language: "en" | "zh" | "ar"): string {
  if (language === "en") return message;
  return (
    (text as Record<string, readonly [string, string]>)[message]?.[language === "zh" ? 0 : 1] ??
    message
  );
}

export function useSettingsText() {
  const { language } = useI18n();
  return (message: string): string => translateSettings(message, language);
}
