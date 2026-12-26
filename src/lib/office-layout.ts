/**
 * Positions on the letters that offices fill in, in points from the top left of the page; every
 * `y` is the middle of a line. The template script and the browser both use them.
 */
export const CAMPUS_LETTER = {
  page: { width: 595.28, height: 841.89 },
  left: 72, right: 528, size: 12.5, pitch: 21.6, indent: 36,
  ref: { x: 72, y: 212, valueX: 96, w: 200 },
  date: { x: 432, y: 212, valueX: 466 },
  bodyY: 432, maxLines: 8,
  /** The least `y` of the signature line. A long body moves it down. */
  signY: 588, signX: 388, signW: 140,
} as const;

export const TU_LETTER = {
  page: { width: 595.28, height: 841.89 },
  left: 86, right: 528, size: 12.5, pitch: 18.6,
  ref: { x: 62, y: 220, valueX: 166, w: 150 },
  date: { x: 412, y: 220, valueX: 470 },
  bodyY: 436, maxLines: 8,
  signY: 606, signX: 86, signW: 105,
  stamp: { x: 270, w: 125 },
} as const;

/** Both sides of the hospital's OPD ticket. */
export const OPD_TICKET = {
  page: { width: 419.53, height: 595.28 },
  ticketNo: { x: 300, y: 86, w: 100 },
  notes: { x: 35, y: 168, w: 350, h: 156, firstY: 184, maxLines: 8 },
  allergy: { x: 143, y: 350, w: 242, h: 21 },
  /** The rows of the patient's label: names in a left and a right column. */
  label: {
    y: 392, pitch: 19, x: 40, valueX: 122, valueW: 130, rightX: 262, rightValueX: 332, rightW: 64, size: 10.5,
    rows: [
      ["room", "कोठा नं.", "queue", "पालो नं."],
      ["hospitalNo", "HOSPITAL NO", "charges", "Charges [Rs.]"],
      ["department", "DEPT"],
      ["name", "NAME"],
      ["ageSex", "AGE / SEX"],
      ["address", "ADDRESS"],
      ["date", "REG. DATE"],
    ],
  },
  back: {
    x: 32, w: 355,
    header: { y: 26, h: 22 },
    advice: { firstY: 72, maxLines: 11 },
    planBox: { y: 292, h: 22 },
    plan: { firstY: 330, maxLines: 5 },
    linePitch: 19,
    referY: 470, deptX: 150, deptW: 105,
    urgency: { ROUTINE: { x: 272, w: 42 }, URGENT: { x: 324, w: 40 } },
    signY: 530, nameX: 112, nameW: 145, signX: 300,
    signature: { x: 300, y: 500, w: 87, h: 44 },
  },
} as const;
