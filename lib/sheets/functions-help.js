// Short help for the functions people use most, shown while typing a formula: name(arguments) and what it does.
// Optional arguments are in [brackets]. Every other supported function is still offered by name.
const H = (args, about, group) => ({ args, about, group });

export const FUNCTION_HELP = {
  SUM: H("number1, [number2], …", "Adds numbers and ranges.", "Math"),
  AVERAGE: H("number1, [number2], …", "The mean of the numbers.", "Statistics"),
  COUNT: H("value1, [value2], …", "How many cells hold numbers.", "Statistics"),
  COUNTA: H("value1, [value2], …", "How many cells aren't empty.", "Statistics"),
  COUNTBLANK: H("range", "How many cells are empty.", "Statistics"),
  MIN: H("number1, [number2], …", "The smallest number.", "Statistics"),
  MAX: H("number1, [number2], …", "The largest number.", "Statistics"),
  MEDIAN: H("number1, [number2], …", "The middle value.", "Statistics"),
  "MODE.SNGL": H("number1, [number2], …", "The most common value.", "Statistics"),
  "STDEV.S": H("number1, [number2], …", "Standard deviation of a sample.", "Statistics"),
  "STDEV.P": H("number1, [number2], …", "Standard deviation of a whole population.", "Statistics"),
  "VAR.S": H("number1, [number2], …", "Variance of a sample.", "Statistics"),
  CORREL: H("array1, array2", "Correlation between two sets of values.", "Statistics"),
  SLOPE: H("known_ys, known_xs", "Slope of the best-fit line.", "Statistics"),
  INTERCEPT: H("known_ys, known_xs", "Where the best-fit line crosses the y axis.", "Statistics"),
  RSQ: H("known_ys, known_xs", "R² of the best-fit line.", "Statistics"),
  FORECAST: H("x, known_ys, known_xs", "Predicts a value from a linear trend.", "Statistics"),
  "PERCENTILE.INC": H("array, k", "The k-th percentile (k between 0 and 1).", "Statistics"),
  "QUARTILE.INC": H("array, quart", "A quartile (0–4) of the values.", "Statistics"),
  "RANK.EQ": H("number, ref, [order]", "A number's rank in a list (order 0 = largest first).", "Statistics"),
  LARGE: H("array, k", "The k-th largest value.", "Statistics"),
  SMALL: H("array, k", "The k-th smallest value.", "Statistics"),
  "T.TEST": H("array1, array2, tails, type", "Probability from Student's t-test.", "Statistics"),
  "NORM.DIST": H("x, mean, standard_dev, cumulative", "Normal distribution.", "Statistics"),
  COUNTIF: H("range, criteria", "Counts cells that match, e.g. \">100\" or \"Done\".", "Conditional"),
  COUNTIFS: H("range1, criteria1, [range2, criteria2], …", "Counts rows matching every condition.", "Conditional"),
  SUMIF: H("range, criteria, [sum_range]", "Adds the cells whose row matches.", "Conditional"),
  SUMIFS: H("sum_range, range1, criteria1, [range2, criteria2], …", "Adds where every condition matches.", "Conditional"),
  AVERAGEIF: H("range, criteria, [average_range]", "Averages the cells that match.", "Conditional"),
  AVERAGEIFS: H("average_range, range1, criteria1, …", "Averages where every condition matches.", "Conditional"),
  MAXIFS: H("max_range, range1, criteria1, …", "Largest value where conditions match.", "Conditional"),
  MINIFS: H("min_range, range1, criteria1, …", "Smallest value where conditions match.", "Conditional"),
  IF: H("logical_test, value_if_true, [value_if_false]", "One value if a test is true, another if not.", "Logic"),
  IFS: H("test1, value1, [test2, value2], …", "The value for the first test that's true.", "Logic"),
  IFERROR: H("value, value_if_error", "A fallback when a formula gives an error.", "Logic"),
  IFNA: H("value, value_if_na", "A fallback for #N/A.", "Logic"),
  AND: H("logical1, [logical2], …", "TRUE when every test is true.", "Logic"),
  OR: H("logical1, [logical2], …", "TRUE when any test is true.", "Logic"),
  NOT: H("logical", "Flips TRUE and FALSE.", "Logic"),
  SWITCH: H("expression, value1, result1, …, [default]", "Picks a result by matching a value.", "Logic"),
  XLOOKUP: H("lookup_value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode]", "Finds a value and returns the matching item.", "Lookup"),
  VLOOKUP: H("lookup_value, table_array, col_index, [range_lookup]", "Looks down the first column of a table (FALSE for an exact match).", "Lookup"),
  HLOOKUP: H("lookup_value, table_array, row_index, [range_lookup]", "Looks along the first row of a table.", "Lookup"),
  INDEX: H("array, row_num, [column_num]", "The value at a row and column of a range.", "Lookup"),
  MATCH: H("lookup_value, lookup_array, [match_type]", "The position of a value in a range (0 for exact).", "Lookup"),
  XMATCH: H("lookup_value, lookup_array, [match_mode], [search_mode]", "The position of a value in a range.", "Lookup"),
  CHOOSE: H("index, value1, [value2], …", "Picks the index-th value.", "Lookup"),
  OFFSET: H("reference, rows, cols, [height], [width]", "A range shifted from a starting cell.", "Lookup"),
  INDIRECT: H("ref_text", "The cell named by some text, e.g. \"B2\".", "Lookup"),
  ROW: H("[reference]", "A cell's row number.", "Lookup"),
  COLUMN: H("[reference]", "A cell's column number.", "Lookup"),
  ROWS: H("array", "How many rows a range has.", "Lookup"),
  COLUMNS: H("array", "How many columns a range has.", "Lookup"),
  FILTER: H("array, include, [if_empty]", "The rows where a test is true (spills).", "Dynamic arrays"),
  SORT: H("array, [sort_index], [sort_order], [by_col]", "A sorted copy (sort_order -1 for largest first).", "Dynamic arrays"),
  SORTBY: H("array, by_array1, [order1], …", "Sorts by other ranges.", "Dynamic arrays"),
  UNIQUE: H("array, [by_col], [exactly_once]", "The distinct values.", "Dynamic arrays"),
  SEQUENCE: H("rows, [columns], [start], [step]", "A run of numbers.", "Dynamic arrays"),
  TRANSPOSE: H("array", "Swaps rows and columns.", "Dynamic arrays"),
  ROUND: H("number, num_digits", "Rounds to a number of digits.", "Math"),
  ROUNDUP: H("number, num_digits", "Rounds away from zero.", "Math"),
  ROUNDDOWN: H("number, num_digits", "Rounds towards zero.", "Math"),
  INT: H("number", "Rounds down to a whole number.", "Math"),
  ABS: H("number", "The number without its sign.", "Math"),
  MOD: H("number, divisor", "The remainder after dividing.", "Math"),
  POWER: H("number, power", "A number raised to a power.", "Math"),
  SQRT: H("number", "The square root.", "Math"),
  EXP: H("number", "e raised to a power.", "Math"),
  LN: H("number", "Natural logarithm.", "Math"),
  LOG10: H("number", "Base-10 logarithm.", "Math"),
  PRODUCT: H("number1, [number2], …", "Multiplies numbers.", "Math"),
  SUMPRODUCT: H("array1, [array2], …", "Multiplies ranges item by item and adds the results.", "Math"),
  RAND: H("", "A random number between 0 and 1.", "Math"),
  RANDBETWEEN: H("bottom, top", "A random whole number in a range.", "Math"),
  PI: H("", "π", "Math"),
  CONCAT: H("text1, [text2], …", "Joins text.", "Text"),
  TEXTJOIN: H("delimiter, ignore_empty, text1, …", "Joins text with a separator.", "Text"),
  LEFT: H("text, [num_chars]", "Characters from the start.", "Text"),
  RIGHT: H("text, [num_chars]", "Characters from the end.", "Text"),
  MID: H("text, start_num, num_chars", "Characters from the middle.", "Text"),
  LEN: H("text", "How many characters.", "Text"),
  UPPER: H("text", "In capitals.", "Text"),
  LOWER: H("text", "In small letters.", "Text"),
  PROPER: H("text", "With Each Word Capitalised.", "Text"),
  TRIM: H("text", "Without extra spaces.", "Text"),
  SUBSTITUTE: H("text, old_text, new_text, [instance_num]", "Replaces text.", "Text"),
  FIND: H("find_text, within_text, [start_num]", "Where text appears (case-sensitive).", "Text"),
  SEARCH: H("find_text, within_text, [start_num]", "Where text appears (any case, wildcards).", "Text"),
  TEXT: H("value, format_text", "A number as text in a format, e.g. \"0.00\".", "Text"),
  VALUE: H("text", "Text as a number.", "Text"),
  TODAY: H("", "Today's date.", "Date"),
  NOW: H("", "The date and time now.", "Date"),
  DATE: H("year, month, day", "A date from its parts.", "Date"),
  YEAR: H("date", "The year of a date.", "Date"),
  MONTH: H("date", "The month of a date (1–12).", "Date"),
  DAY: H("date", "The day of a date.", "Date"),
  WEEKDAY: H("date, [return_type]", "The day of the week as a number.", "Date"),
  EDATE: H("start_date, months", "A date some months away.", "Date"),
  EOMONTH: H("start_date, months", "The last day of a month.", "Date"),
  DATEDIF: H("start_date, end_date, unit", "Years (\"Y\"), months (\"M\") or days (\"D\") between dates.", "Date"),
  NETWORKDAYS: H("start_date, end_date, [holidays]", "Working days between dates.", "Date"),
  WORKDAY: H("start_date, days, [holidays]", "The date some working days away.", "Date"),
  PMT: H("rate, nper, pv, [fv], [type]", "Payment on a loan per period.", "Finance"),
  FV: H("rate, nper, pmt, [pv], [type]", "Future value of an investment.", "Finance"),
  PV: H("rate, nper, pmt, [fv], [type]", "Present value of an investment.", "Finance"),
  NPV: H("rate, value1, [value2], …", "Net present value of cash flows.", "Finance"),
  IRR: H("values, [guess]", "Internal rate of return.", "Finance"),
  ISBLANK: H("value", "TRUE if the cell is empty.", "Information"),
  ISNUMBER: H("value", "TRUE if it's a number.", "Information"),
  ISTEXT: H("value", "TRUE if it's text.", "Information"),
  ISERROR: H("value", "TRUE if it's any error.", "Information"),
};

// Which argument the cursor is in, for a formula typed so far: { name, index } of the innermost open function
export function activeCall(text) {
  const stack = [];
  let inString = false;
  let token = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (/[A-Za-z0-9_.]/.test(ch)) { token += ch; continue; }
    if (ch === "(") stack.push({ name: token.toUpperCase(), index: 0 });
    else if (ch === ")") stack.pop();
    else if (ch === "," && stack.length) stack[stack.length - 1].index++;
    token = "";
  }
  return stack.length ? stack[stack.length - 1] : null;
}

// The function name being typed at the end of a formula, for autocomplete: e.g. "=SU" → "SU"
export function typingName(text) {
  const m = /(?:^|[=(,+\-*/^&<>:;\s])([A-Za-z][A-Za-z0-9_.]*)$/.exec(text);
  if (!m) return null;
  // Not inside a string
  const quotes = (text.slice(0, text.length - m[1].length).match(/"/g) || []).length;
  return quotes % 2 ? null : m[1];
}
