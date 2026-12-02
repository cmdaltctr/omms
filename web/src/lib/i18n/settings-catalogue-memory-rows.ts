/**
 * Chinese and Arabic texts for the catalogue rows of the Memory, Memorisation and Skills pages
 * (`settings-catalogue-memory.ts`). The English text is the key.
 */
export const settingsCatalogueMemoryRowText = {
  "Import past sessions automatically": ["自动导入过往会话", "استيراد الجلسات السابقة تلقائياً"],
  "Reads sessions from before OMMS was set up and saves memories from them.": [
    "读取设置 OMMS 之前的会话，并从中保存记忆。",
    "يقرأ الجلسات التي سبقت إعداد OMMS ويحفظ منها ذكريات.",
  ],
  "Folder maps": ["文件夹映射", "خرائط المجلدات"],
  "Tells OMMS where a project folder moved to, so old sessions find their project.": [
    "告诉 OMMS 项目文件夹搬到了哪里，让旧会话找到自己的项目。",
    "يخبر OMMS إلى أين انتقل مجلد المشروع لتجد الجلسات القديمة مشروعها.",
  ],
  "Ignored folders": ["忽略的文件夹", "المجلدات المتجاهلة"],
  "Folders that an import skips.": ["导入时跳过的文件夹。", "المجلدات التي يتخطاها الاستيراد."],
  "AI folder matching fallback": ["AI 文件夹匹配回退", "مساعدة الذكاء الاصطناعي لمطابقة المجلدات"],
  "Asks your external model to match missing folders that local rules cannot place, using folder paths and, where known, Git remotes of existing projects.":
    [
      "当本地规则无法匹配缺失文件夹时，仅发送文件夹路径及已知现有项目的 Git 远程地址，让外部模型协助匹配。",
      "يطلب من النموذج الخارجي مطابقة المجلدات المفقودة التي تعذّر على القواعد المحلية مطابقتها، باستخدام مسارات المجلدات وعناوين Git البعيدة للمشاريع القائمة عند توافرها.",
    ],
  "Tidy the profile automatically": ["自动整理画像", "ترتيب الملف الشخصي تلقائياً"],
  "Removes profile items that are old and have little support.": [
    "移除陈旧且依据很少的画像条目。",
    "يزيل عناصر الملف الشخصي القديمة وقليلة الدعم.",
  ],
  "Profile tidy interval": ["画像整理间隔", "الفاصل بين ترتيبات الملف الشخصي"],
  "How many analysed prompts pass between profile tidy-ups.": [
    "两次画像整理之间间隔多少条已分析的提示。",
    "كم مطالبة محلَّلة تمرّ بين كل ترتيب للملف الشخصي.",
  ],
  "No user email": ["没有用户邮箱时", "عند عدم وجود بريد المستخدم"],
  "What learning does when no user email is known: save to a profile called unknown, or skip the prompts.":
    [
      "不知道用户邮箱时学习怎么做：保存到名为 unknown 的画像，或跳过这些提示。",
      "ما يفعله التعلّم عند عدم معرفة بريد المستخدم: الحفظ في ملف شخصي باسم unknown أو تخطي المطالبات.",
    ],
  "Learn anyway": ["仍然学习", "التعلّم على أي حال"],
  Skip: ["跳过", "تخطّي"],
  "Fade old items": ["淡化旧条目", "إضعاف العناصر القديمة"],
  "Lowers the weight of old profile items before each merge, so newer habits count more.": [
    "每次合并前降低旧画像条目的权重，让较新的习惯更重要。",
    "يخفض وزن عناصر الملف الشخصي القديمة قبل كل دمج، فتحظى العادات الأحدث بأهمية أكبر.",
  ],
  "Model input": ["模型输入", "مدخلات النموذج"],
  "What the model reads each time it learns: your prompts with a profile summary and guidance, or the prompts alone.":
    [
      "模型每次学习时读取的内容：你的提示加上画像摘要和指引，或只有提示。",
      "ما يقرؤه النموذج في كل مرة يتعلم فيها: مطالباتك مع ملخص الملف الشخصي وإرشادات، أو المطالبات وحدها.",
    ],
  "Prompts with profile and guidance": [
    "提示加画像摘要和指引",
    "المطالبات مع ملخص الملف الشخصي وإرشادات",
  ],
  "Prompts only": ["仅提示", "المطالبات فقط"],
  "Check older items": ["检查旧条目", "فحص العناصر القديمة"],
  "Asks the model to check older profile items against new prompts after each learning pass.": [
    "每次学习后，请模型对照新的提示检查较旧的画像条目。",
    "يطلب من النموذج فحص عناصر الملف الشخصي القديمة مقابل المطالبات الجديدة بعد كل جولة تعلّم.",
  ],
  "Notice when done": ["完成时提示", "إشعار عند الانتهاء"],
  "Shows a short notice when a learning pass ends. Claude Code shows it on your next prompt.": [
    "学习结束时显示一条简短提示。Claude Code 会在你的下一条提示时显示。",
    "يعرض إشعاراً قصيراً عند انتهاء جولة التعلّم. يعرضه Claude Code عند مطالبتك التالية.",
  ],
  "During a catch-up run": ["补齐运行期间", "أثناء تشغيل اللحاق"],
  "Keeps live learning running, or pauses it, while a profile catch-up run is active.": [
    "画像补齐运行期间，让实时学习继续，或暂停它。",
    "يُبقي التعلّم المباشر يعمل أو يوقفه مؤقتاً أثناء تشغيل اللحاق بالملف الشخصي.",
  ],
  "Keep learning": ["继续学习", "متابعة التعلّم"],
  Pause: ["暂停", "إيقاف مؤقت"],
  "Memories per search": ["每次搜索的记忆数", "عدد الذكريات في كل بحث"],
  "The most memories one search returns.": [
    "一次搜索最多返回的记忆数。",
    "أكبر عدد من الذكريات يعيده بحث واحد.",
  ],
  "Conversation size when saving": ["保存时的对话大小", "حجم المحادثة عند الحفظ"],
  "How much of a conversation OMMS reads when it writes a memory.": [
    "OMMS 撰写记忆时读取多少对话内容。",
    "مقدار المحادثة الذي يقرؤه OMMS عند كتابة ذكرى.",
  ],
  "Conversation size for the profile": ["画像所用的对话大小", "حجم المحادثة للملف الشخصي"],
  "How much text OpenCode reads each time it learns your profile.": [
    "OpenCode 每次学习你的画像时读取多少文本。",
    "مقدار النص الذي يقرؤه OpenCode في كل مرة يتعلم فيها ملفك الشخصي.",
  ],
  "Memory text per prompt": ["每条提示的记忆文本量", "نص الذكريات لكل مطالبة"],
  "The most memory text one prompt can carry, in small word pieces.": [
    "一条提示最多可携带的记忆文本量，以小的词片段计算。",
    "أكبر قدر من نص الذكريات يمكن أن تحمله مطالبة واحدة، بقطع كلمات صغيرة.",
  ],
  "Match strictness": ["匹配严格度", "صرامة المطابقة"],
  "How close a memory must be to your prompt to come back. A higher number is stricter.": [
    "记忆与你的提示要多接近才会被返回。数字越高越严格。",
    "مدى اقتراب الذكرى من مطالبتك لتعود. الرقم الأعلى أكثر صرامة.",
  ],
  "Memories added back after a summary": [
    "会话被总结后加回的记忆数",
    "عدد الذكريات المضافة من جديد بعد التلخيص",
  ],
  "The most memories added back when a session is compacted or resumed.": [
    "会话被压缩或恢复时最多补回的记忆数。",
    "أكبر عدد من الذكريات يُعاد عند ضغط الجلسة أو استئنافها.",
  ],
  "Add memories to the first message": [
    "把记忆加入第一条消息",
    "إضافة الذكريات إلى الرسالة الأولى",
  ],
  "Adds the memories that match the opening search to the first message of a session.": [
    "把与开场搜索相符的记忆加入会话的第一条消息。",
    "يضيف الذكريات المطابقة لبحث البداية إلى الرسالة الأولى من الجلسة.",
  ],
  "Opening search text": ["开场搜索文本", "نص بحث البداية"],
  "What OMMS searches for when it builds the first message.": [
    "OMMS 构建第一条消息时搜索的内容。",
    "ما يبحث عنه OMMS عند إعداد الرسالة الأولى.",
  ],
  "Give subagents memories": ["给子代理提供记忆", "منح الوكلاء الفرعيين الذكريات"],
  "Each subagent session gets the memories that match its task.": [
    "每个子代理会话都会得到与其任务相符的记忆。",
    "تحصل كل جلسة وكيل فرعي على الذكريات المطابقة لمهمتها.",
  ],
  "Add memories back after a summary": [
    "会话被总结后加回记忆",
    "إضافة الذكريات من جديد بعد التلخيص",
  ],
  "Adds the session's own memories back after a compaction or a resume.": [
    "压缩或恢复后，把该会话自己的记忆补回来。",
    "يعيد ذكريات الجلسة نفسها بعد الضغط أو الاستئناف.",
  ],
  "How word matches join the results": [
    "词语匹配如何并入结果",
    "كيف تنضم مطابقات الكلمات إلى النتائج",
  ],
  "Chooses between a bonus for word matches and a merge of two ranked lists.": [
    "在为词语匹配加分与合并两个排名列表之间选择。",
    "يختار بين مكافأة لتطابق الكلمات ودمج قائمتين مرتّبتين.",
  ],
  "Reorder results with a reranker": [
    "用重排序器重新排列结果",
    "إعادة ترتيب النتائج بمعيد الترتيب",
  ],
  "Asks a reranker server to put the best memories first. If it fails, search works as before.": [
    "请重排序服务器把最好的记忆排在前面。若失败，搜索照常进行。",
    "يطلب من خادم إعادة الترتيب وضع أفضل الذكريات أولاً. إن فشل يعمل البحث كالمعتاد.",
  ],
  "Reranker server address": ["重排序服务器地址", "عنوان خادم إعادة الترتيب"],
  "The web address of the reranker server.": [
    "重排序服务器的网址。",
    "عنوان الويب لخادم إعادة الترتيب.",
  ],
  "Reranker model": ["重排序模型", "نموذج إعادة الترتيب"],
  "The model name sent to the reranker server.": [
    "发送给重排序服务器的模型名称。",
    "اسم النموذج المرسل إلى خادم إعادة الترتيب.",
  ],
  "Reranker key": ["重排序密钥", "مفتاح إعادة الترتيب"],
  "The key for the reranker server, when it needs one.": [
    "重排序服务器的密钥（需要时才填）。",
    "مفتاح خادم إعادة الترتيب عندما يحتاج إليه.",
  ],
  "Reranker wait time": ["重排序等待时间", "مدة انتظار إعادة الترتيب"],
  "How long a search waits for the reranker before it carries on without it.": [
    "搜索等待重排序器多久，然后不再等待继续进行。",
    "المدة التي ينتظرها البحث معيد الترتيب قبل أن يتابع من دونه.",
  ],
  "Minimum score": ["最低分数", "أدنى درجة"],
  "Drops reranked memories whose score is below this number before keeping the top results. Leave empty for no cutoff.":
    [
      "在保留最靠前的结果之前，丢弃分数低于此数值的重排序记忆。留空则不设下限。",
      "يستبعد الذكريات المعاد ترتيبها التي تقل درجتها عن هذا الرقم قبل الاحتفاظ بالنتائج العليا. اتركه فارغاً لعدم وضع حد أدنى.",
    ],
  "Largest memorisation": ["最大的记忆存档", "أكبر حفظ"],
  "The biggest piece of text OMMS accepts as one memorisation.": [
    "OMMS 接受作为一条记忆存档的最大文本。",
    "أكبر قطعة نص يقبلها OMMS كحفظ واحد.",
  ],
  "Memorisation size unit": ["记忆存档大小单位", "وحدة حجم الحفظ"],
  "Counts the largest memorisation in characters or in word pieces.": [
    "按字符或词片段计算最大的记忆存档。",
    "يحسب أكبر حفظ بالأحرف أو بقطع الكلمات.",
  ],
  "Short note length": ["短笔记长度", "طول الملاحظة القصيرة"],
  "The size of the Short preset, in characters. Short is the note length agents pick for a small note.":
    [
      "“短”预设的大小，以字符计。代理为小笔记选用此长度。",
      "حجم القيمة المسبقة قصير بالأحرف. يختارها الوكلاء لملاحظة صغيرة.",
    ],
  "Medium note length": ["中等笔记长度", "طول الملاحظة المتوسطة"],
  "The size of the Medium preset, in characters. It must be larger than Short.": [
    "“中”预设的大小，以字符计。必须大于“短”。",
    "حجم القيمة المسبقة متوسط بالأحرف. يجب أن يكون أكبر من قصير.",
  ],
  "Long note length": ["长笔记长度", "طول الملاحظة الطويلة"],
  "The size of the Long preset, in characters. It must be larger than Medium.": [
    "“长”预设的大小，以字符计。必须大于“中”。",
    "حجم القيمة المسبقة طويل بالأحرف. يجب أن يكون أكبر من متوسط.",
  ],
  "Saving a session again": ["再次保存同一会话", "حفظ الجلسة نفسها مرة أخرى"],
  "Adds a new memorisation or replaces the old one when the same session is saved again.": [
    "同一会话再次保存时，新增一条记忆存档或替换旧的。",
    "يضيف حفظاً جديداً أو يستبدل القديم عند حفظ الجلسة نفسها مرة أخرى.",
  ],
  "Reorder recalled text with the reranker": [
    "用重排序器重新排列调出的文本",
    "إعادة ترتيب النص المستدعى بمعيد الترتيب",
  ],
  "Experimental. Puts the best matches of a text recall first, using the reranker.": [
    "实验性。用重排序器把文本调用中最好的匹配排在前面。",
    "تجريبي. يضع أفضل مطابقات استدعاء النص أولاً باستخدام معيد الترتيب.",
  ],
} as const;
