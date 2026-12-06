import { HttpException } from '@nestjs/common';

/** Friendly Syrian-Arabic messages. The raw error text is never shown to the customer. */
export const GENERIC_FAILURE = 'ما قدرت أكمل هالطلب هلأ 😅 جرّب بعد قليل، وإذا ضل نفس الشي تواصل مع فريق الدعم.';
export const PENDING_ORDER_MESSAGE =
  'لسا عندك طلب معلّق بانتظار تأكيدك 🙂 تحب أعدّله بدل ما يتأكد؟ احكيلي شو بدك تغيّر، أو أكّده/ألغيه من الأزرار تحت.';
export const BUSY_MESSAGE = 'حاول بعد قليل 🙏';

type Names = ReadonlyMap<number, string>;
type Rule = [RegExp, (m: RegExpMatchArray, names: Names) => string];

const name = (names: Names, id: string | undefined): string => {
  const found = id ? names.get(Number(id)) : undefined;
  return found ? `«${found}»` : 'هي اللعبة';
};

const RULES: Rule[] = [
  [/Order price changed/i, () => 'تغيّر السعر من وقت المعاينة. خلينا نجهّز الطلب من جديد ونتأكد من المبلغ.'],
  [/Complete a rental of game/i, () => 'لازم تكمل إيجار هاللعبة قبل ما تقدر تشتريها. بتحب تستأجرها؟'],
  [/Insufficient stock for game (\d+)/i, (m, n) =>
    `للأسف ما في كمية كافية من ${name(n, m[1])} بالفترة يلي اخترتها 😅 فيك تقلّل الكمية أو تغيّر التواريخ، وقلي شو بتفضّل وبشوفلك.`],
  [/Game (\d+) is inactive|not physically available/i, (m, n) =>
    `${name(n, m[1])} مو متاحة حالياً. بدك أرشّحلك لعبة قريبة منها؟`],
  [/Game not found/i, () => 'ما لقيت هي اللعبة عنا. تأكد من الاسم أو خليني أبحثلك عنها.'],
  [/start must be today or within the next 7 days/i, () =>
    'تاريخ بداية الإيجار لازم يكون من اليوم لحد 7 أيام قدام. اختار تاريخ ضمن هالمدة.'],
  [/duration must be between 1 and 30 days/i, () => 'مدة الإيجار لازم تكون من يوم لـ30 يوم. كم يوم بدك؟'],
  [/duration must equal the difference/i, () => 'في خلل بحساب مدة الإيجار. احكيلي تاريخ البداية وعدد الأيام وبرتبها.'],
  [/valid YYYY-MM-DD/i, () => 'ما فهمت تاريخ الإيجار. احكيلي من أي يوم بدك وكم يوم.'],
  [/Purchase items cannot have rental/i, () => 'الشراء ما بيحتاج تواريخ إيجار. بس احكيلي اللعبة والكمية.'],
  [/Coupons are allowed only for rentals/i, () => 'الكوبون بيشتغل مع الإيجار بس، مو مع الشراء.'],
  [/Coupon already used/i, () => 'هالكوبون انستعمل من قبل. بتحب نكمل بدونه؟'],
  [/Minimum coupon order amount/i, () => 'قيمة الطلب أقل من الحد الأدنى لهالكوبون. فيك تضيف شي أو تكمل بدونه.'],
  [/Coupon is not valid|usage limit reached|Coupon not found/i, () =>
    'هالكوبون مو صالح أو منتهي أو مو لحسابك. بتحب نكمل بدونه؟'],
  [/Duplicate game IDs/i, () => 'نفس اللعبة انذكرت مرتين. بدل ما تكررها قلي الكمية.'],
  [/Provide at least 1 item|Invalid ID/i, () => 'لازم تختار لعبة وحدة على الأقل. شو اللعبة يلي بدك ياها؟'],
  [/exceeds supported range/i, () => 'قيمة الطلب كبيرة كتير. جرّب تقلّل الكمية أو المدة.'],
  [/require reconciliation/i, () => 'ما قدرت أتأكد من الكمية المتاحة هلأ. جرّب بعد قليل أو تواصل مع الدعم.'],
];

/** Turns any failure into a short friendly message. Unknown errors become a generic, safe one. */
export function friendlyMessage(error: unknown, names: Names = new Map()): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    const raw =
      typeof body === 'string' ? body : [(body as { message?: unknown }).message].flat().filter(Boolean).join(' ');
    for (const [pattern, build] of RULES) {
      const match = raw.match(pattern);
      if (match) return build(match, names);
    }
  }
  return GENERIC_FAILURE;
}
