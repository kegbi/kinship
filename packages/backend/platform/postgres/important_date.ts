/**
 * How an important date reads where its next yearly occurrence is listed,
 * stated once so Today and the directory never call one date two things.
 *
 * Both functions return raw SQL text to embed with `sql.raw`. `alias` is the
 * name a query gave its `crm.person_dates` row, written by this repository.
 */

/** The date's own label, or the standard words for its kind. */
export function importantDateTitleSql(alias: string): string {
  return `coalesce(${alias}.label, case ${alias}.kind
    when 'birthday' then 'Birthday' when 'deceased' then 'Death anniversary'
    when 'first_met' then 'First met' when 'anniversary' then 'Anniversary'
    else 'Important date' end)`;
}

/**
 * How many years the occurrence on `occursOn` marks, or null when the stored
 * year is missing or approximate, since a guess must not read as a count.
 */
export function importantDateYearsSql(alias: string, occursOn: string): string {
  return `case when not ${alias}.is_year_approximate
    then extract(year from ${occursOn})::int - ${alias}.year end`;
}
