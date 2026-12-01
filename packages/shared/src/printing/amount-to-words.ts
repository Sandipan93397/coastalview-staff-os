/**
 * Indian Numbering System Currency Formatter (Paise to Words)
 * e.g., 1386000 -> "Rupees Thirteen Thousand Eight Hundred Sixty Only"
 * e.g., 125050  -> "Rupees One Thousand Two Hundred Fifty and Fifty Paise Only"
 */

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen"
];

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety"
];

function convertBelowThousand(n: number): string {
  let str = "";
  if (n >= 100) {
    str += ONES[Math.floor(n / 100)] + " Hundred ";
    n %= 100;
  }
  if (n > 0) {
    if (n < 20) {
      str += ONES[n] + " ";
    } else {
      str += TENS[Math.floor(n / 10)] + " ";
      if (n % 10 > 0) {
        str += ONES[n % 10] + " ";
      }
    }
  }
  return str.trim();
}

/**
 * Converts a positive number to Indian numbering words (Crores, Lakhs, Thousands, Hundreds)
 */
function numberToIndianWords(num: number): string {
  if (num === 0) return "Zero";

  let words = "";

  const crore = Math.floor(num / 10000000);
  num %= 10000000;

  const lakh = Math.floor(num / 100000);
  num %= 100000;

  const thousand = Math.floor(num / 1000);
  num %= 1000;

  const remainder = num;

  if (crore > 0) {
    words += numberToIndianWords(crore) + " Crore ";
  }
  if (lakh > 0) {
    words += convertBelowThousand(lakh) + " Lakh ";
  }
  if (thousand > 0) {
    words += convertBelowThousand(thousand) + " Thousand ";
  }
  if (remainder > 0) {
    words += convertBelowThousand(remainder) + " ";
  }

  return words.trim();
}

/**
 * Main export: Convert paise (integer) to standard Indian Rupee words format
 * e.g. 1386000 -> "Rupees Thirteen Thousand Eight Hundred Sixty Only"
 */
export function convertPaiseToWords(paise: number): string {
  if (paise === 0 || isNaN(paise)) {
    return "Rupees Zero Only";
  }

  const isNegative = paise < 0;
  const absPaise = Math.abs(Math.round(paise));

  const rupees = Math.floor(absPaise / 100);
  const remainderPaise = absPaise % 100;

  let result = "";

  if (rupees > 0) {
    result = "Rupees " + numberToIndianWords(rupees);
  } else {
    result = "Rupees Zero";
  }

  if (remainderPaise > 0) {
    const paiseWords = convertBelowThousand(remainderPaise);
    result += " and " + paiseWords + " Paise";
  }

  result += " Only";

  return isNegative ? "Minus " + result : result;
}
