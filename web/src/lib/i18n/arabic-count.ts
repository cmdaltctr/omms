/**
 * Arabic counted nouns change form with the number: 1 and 2 have their own words, 3 to 10 take
 * the plural, 11 to 99 take the singular with tanween, and 100 takes the plain singular. The
 * one-text-per-key tables cannot hold that, so these messages pick their form here.
 */
type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

const FORMS: Readonly<Record<string, Forms>> = {
  "{count} days": {
    one: "يوم واحد",
    two: "يومان",
    few: "{count} أيام",
    many: "{count} يوماً",
    other: "{count} يوم",
  },
  "{count} hours": {
    one: "ساعة واحدة",
    two: "ساعتان",
    few: "{count} ساعات",
    many: "{count} ساعة",
    other: "{count} ساعة",
  },
  "Apply {count} proposals?": {
    one: "تطبيق مقترح واحد؟",
    two: "تطبيق مقترحين؟",
    few: "تطبيق {count} مقترحات؟",
    many: "تطبيق {count} مقترحاً؟",
    other: "تطبيق {count} مقترح؟",
  },
  "{count} workflows": {
    one: "سير عمل واحد",
    two: "مسارا عمل",
    few: "{count} مسارات عمل",
    many: "{count} مسارَ عمل",
    other: "{count} مسار عمل",
  },
  "{count} runs": {
    one: "تشغيل واحد",
    two: "تشغيلان",
    few: "{count} تشغيلات",
    many: "{count} تشغيلاً",
    other: "{count} تشغيل",
  },
  "{count} steps": {
    one: "خطوة واحدة",
    two: "خطوتان",
    few: "{count} خطوات",
    many: "{count} خطوة",
    other: "{count} خطوة",
  },
  "{count} uses": {
    one: "استخدام واحد",
    two: "استخدامان",
    few: "{count} استخدامات",
    many: "{count} استخداماً",
    other: "{count} استخدام",
  },
  "Reject {count} proposals?": {
    one: "رفض مقترح واحد؟",
    two: "رفض مقترحين؟",
    few: "رفض {count} مقترحات؟",
    many: "رفض {count} مقترحاً؟",
    other: "رفض {count} مقترح؟",
  },
  "{count} sessions": {
    one: "جلسة واحدة",
    two: "جلستان",
    few: "{count} جلسات",
    many: "{count} جلسة",
    other: "{count} جلسة",
  },
  "Support: {count} sessions": {
    zero: "قاعدة يدوية (0 جلسات)",
    one: "الدعم: جلسة واحدة",
    two: "الدعم: جلستان",
    few: "الدعم: {count} جلسات",
    many: "الدعم: {count} جلسة",
    other: "الدعم: {count} جلسة",
  },
};

const rules = new Intl.PluralRules("ar");

/** The Arabic text for a counted message, or undefined when the table text applies. */
export function arabicCount(message: string, count: string | number): string | undefined {
  const forms = FORMS[message];
  const value = Number(count);
  if (!forms || !Number.isInteger(value)) return undefined;
  return (forms[rules.select(value)] ?? forms.other).replace("{count}", String(value));
}
