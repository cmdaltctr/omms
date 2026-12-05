/**
 * Messages of Archive all, Auto archive and Restore all on the Skills page: the
 * buttons, the preview dialogs, their results and the refusal words. English message first, then
 * Chinese and Arabic. `settings.ts` merges this table into the Settings table.
 * Arabic counted nouns use the "label: number" form, as the other skill messages do.
 */
export const skillBulkText = {
  "Archive all": ["全部归档", "أرشفة الكل"],
  "Auto archive": ["自动归档", "الأرشفة التلقائية"],
  Refresh: ["刷新", "تحديث"],
  "Refreshing…": ["正在刷新…", "جارٍ التحديث…"],
  "Every skill shown is locked. Unlock one to use this button.": [
    "显示的技能都已锁定。请先解锁一个技能，再使用此按钮。",
    "كل المهارات المعروضة مقفلة. افتح قفل إحداها لاستخدام هذا الزر.",
  ],
  "Archive all unused skills?": ["归档所有未使用的技能？", "أرشفة كل المهارات غير المستخدمة؟"],
  "OMMS moves each skill folder into archived/ and renames its SKILL.md so no host loads it. Locked skills stay. You can restore each skill later.":
    [
      "OMMS 会把每个技能文件夹移入 archived/，并重命名其 SKILL.md，使任何宿主都不会加载它。已锁定的技能保持原位。之后可逐个恢复技能。",
      "ينقل OMMS كل مجلد مهارة إلى archived/ ويعيد تسمية ملف SKILL.md الخاص بها فلا يحمّلها أي مضيف. تبقى المهارات المقفلة في مكانها. يمكنك استعادة كل مهارة لاحقاً.",
    ],
  "{count} skill to archive": ["{count} 个技能待归档", "مهارة واحدة للأرشفة"],
  "{count} skills to archive": ["{count} 个技能待归档", "المهارات للأرشفة: {count}"],
  "Archive {count} skill": ["归档 {count} 个技能", "أرشفة مهارة واحدة"],
  "Archive {count} skills": ["归档 {count} 个技能", "أرشفة المهارات: {count}"],
  "No unlocked unused skill to archive.": [
    "没有可归档的未锁定且未使用的技能。",
    "لا توجد مهارة غير مستخدمة وغير مقفلة للأرشفة.",
  ],
  "{count} locked skill is skipped.": [
    "已跳过 {count} 个已锁定的技能。",
    "تم تخطي مهارة واحدة مقفلة.",
  ],
  "{count} locked skills are skipped.": [
    "已跳过 {count} 个已锁定的技能。",
    "المهارات المقفلة المتخطاة: {count}.",
  ],
  "These skills cannot be archived.": ["以下技能无法归档。", "لا يمكن أرشفة هذه المهارات."],
  "These skills stayed in place.": ["以下技能保持原位。", "بقيت هذه المهارات في مكانها."],
  "Archived {moved} of {total} skill.": [
    "已归档 {moved} / {total} 个技能。",
    "المهارات المؤرشفة: {moved} من {total}.",
  ],
  "Archived {moved} of {total} skills.": [
    "已归档 {moved} / {total} 个技能。",
    "المهارات المؤرشفة: {moved} من {total}.",
  ],
  "In group {name}": ["在分组 {name} 中", "في المجموعة {name}"],
  "Without a group": ["不分组", "بلا مجموعة"],
  "Auto archive unused skills?": [
    "自动归档未使用的技能？",
    "أرشفة المهارات غير المستخدمة تلقائياً؟",
  ],
  "OMMS sorts the skills below into folders inside archived/. Nothing moves until you confirm. Locked skills stay. You can restore each skill later.":
    [
      "OMMS 会把下面的技能分到 archived/ 内的文件夹中。确认之前不会移动任何内容。已锁定的技能保持原位。之后可逐个恢复技能。",
      "يوزّع OMMS المهارات أدناه على مجلدات داخل archived/. لا يُنقل شيء قبل أن تؤكد. تبقى المهارات المقفلة في مكانها. يمكنك استعادة كل مهارة لاحقاً.",
    ],
  "Group skills": ["技能分组方式", "طريقة تجميع المهارات"],
  "By similarity": ["按相似度", "حسب التشابه"],
  "By name": ["按名称", "حسب الاسم"],
  "Grouping skills by similarity. This can take a minute…": [
    "正在按相似度对技能分组。这可能需要一分钟…",
    "جارٍ تجميع المهارات حسب التشابه. قد يستغرق ذلك دقيقة…",
  ],
  "By similarity needs the embedding model.": [
    "按相似度分组需要嵌入模型。",
    "التجميع حسب التشابه يحتاج إلى نموذج التضمين.",
  ],
  "Grouping by similarity needs the embedding model, which is not set up here.": [
    "按相似度分组需要嵌入模型，但这里尚未设置。",
    "التجميع حسب التشابه يحتاج إلى نموذج التضمين، وهو غير مُعدّ هنا.",
  ],
  "The embedding model did not answer in time.": [
    "嵌入模型未能及时响应。",
    "لم يستجب نموذج التضمين في الوقت المحدد.",
  ],
  "The embedding request was cancelled.": ["嵌入请求已取消。", "أُلغي طلب التضمين."],
  "The embedding model returned a result that could not be used.": [
    "嵌入模型返回的结果无法使用。",
    "أعاد نموذج التضمين نتيجة لا يمكن استخدامها.",
  ],
  "The embedding model is not available.": ["嵌入模型不可用。", "نموذج التضمين غير متاح."],
  Groups: ["分组", "المجموعات"],
  "Name of group {name}": ["分组 {name} 的名称", "اسم المجموعة {name}"],
  "Remove group {name}": ["移除分组 {name}", "إزالة المجموعة {name}"],
  "Skills in group {name}": ["分组 {name} 中的技能", "المهارات في المجموعة {name}"],
  "Fix the group names first.": ["请先修正分组名称。", "أصلح أسماء المجموعات أولاً."],
  "This skill was used after the preview, so it stays in place.": [
    "此技能在预览之后被使用过，因此保持原位。",
    "استُخدمت هذه المهارة بعد المعاينة، لذا تبقى في مكانها.",
  ],
  "This skill was locked after the preview, so it stays in place.": [
    "此技能在预览之后被锁定，因此保持原位。",
    "قُفلت هذه المهارة بعد المعاينة، لذا تبقى في مكانها.",
  ],
  "This skill is not among the unused skills shown, so it stays in place.": [
    "此技能不在所显示的未使用技能中，因此保持原位。",
    "هذه المهارة ليست ضمن المهارات غير المستخدمة المعروضة، لذا تبقى في مكانها.",
  ],
  "Skill learning is off, so OMMS cannot tell which skills are unused. Turn it on in Settings under Skill learning.":
    [
      "技能学习已关闭，OMMS 无法判断哪些技能未使用。请在“设置”的“技能学习”中开启。",
      "تعلّم المهارات متوقف، لذا لا يستطيع OMMS معرفة المهارات غير المستخدمة. فعّله من الإعدادات ضمن تعلّم المهارات.",
    ],
  "The group list is missing. Reload the preview and try again.": [
    "缺少分组列表。请重新加载预览后再试。",
    "قائمة المجموعات مفقودة. أعد تحميل المعاينة وحاول مرة أخرى.",
  ],
  "Give the group a name.": ["请为分组命名。", "امنح المجموعة اسماً."],
  "A group name can have at most 40 characters.": [
    "分组名称最多 40 个字符。",
    "يمكن أن يتكون اسم المجموعة من 40 حرفاً على الأكثر.",
  ],
  "The name archived is reserved. Pick another group name.": [
    "名称 archived 为保留名称。请换一个分组名称。",
    "الاسم archived محجوز. اختر اسماً آخر للمجموعة.",
  ],
  "A group name can use only lowercase letters, numbers and dashes.": [
    "分组名称只能使用小写字母、数字和短横线。",
    "يمكن أن يحتوي اسم المجموعة على أحرف صغيرة وأرقام وشرطات فقط.",
  ],
  "A group name cannot start or end with a dash, or hold two dashes in a row.": [
    "分组名称不能以短横线开头或结尾，也不能连续出现两个短横线。",
    "لا يمكن أن يبدأ اسم المجموعة أو ينتهي بشرطة، ولا أن يحتوي على شرطتين متتاليتين.",
  ],
  "A skill already sits in the archive under this group name. Pick another group name.": [
    "归档中已有一个技能使用此分组名称。请换一个分组名称。",
    "توجد مهارة في الأرشيف بهذا الاسم. اختر اسماً آخر للمجموعة.",
  ],
  "Restore all": ["全部恢复", "استعادة الكل"],
  "Restore all archived skills?": ["恢复所有已归档的技能？", "استعادة كل المهارات المؤرشفة؟"],
  "OMMS moves each archived skill folder back to where it was and renames SKILL.md.archived to SKILL.md.":
    [
      "OMMS 会把每个已归档的技能文件夹移回原位置，并把 SKILL.md.archived 重命名为 SKILL.md。",
      "ينقل OMMS كل مجلد مهارة مؤرشفة إلى مكانه السابق ويعيد تسمية SKILL.md.archived إلى SKILL.md.",
    ],
  "{count} skill to restore": ["{count} 个技能待恢复", "مهارة واحدة للاستعادة"],
  "{count} skills to restore": ["{count} 个技能待恢复", "المهارات للاستعادة: {count}"],
  "Restore {count} skill": ["恢复 {count} 个技能", "استعادة مهارة واحدة"],
  "Restore {count} skills": ["恢复 {count} 个技能", "استعادة المهارات: {count}"],
  "No archived skill can be restored.": [
    "没有可恢复的已归档技能。",
    "لا توجد مهارة مؤرشفة يمكن استعادتها.",
  ],
  "These skills cannot be restored.": ["以下技能无法恢复。", "لا يمكن استعادة هذه المهارات."],
  "These skills were not restored.": ["以下技能未恢复。", "لم تتم استعادة هذه المهارات."],
  "Restored {count} skill.": ["已恢复 {count} 个技能。", "تمت استعادة مهارة واحدة."],
  "Restored {count} skills.": ["已恢复 {count} 个技能。", "المهارات المستعادة: {count}."],
} as const;
