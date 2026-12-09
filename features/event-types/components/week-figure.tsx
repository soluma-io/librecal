/**
 * This week's figure: the count while the type is listed, otherwise why there is none. Under its column's
 * heading the count stands alone; in a narrow list, with no heading, it says what it counts ("3 this week").
 */
export function WeekFigure({ active, value, label }: { active: boolean; value: string; label: string }) {
  return (
    <span data-week className="tabular-nums">
      {active ? (
        <>
          {value}
          <span className="@min-[60rem]:hidden"> {label}</span>
        </>
      ) : (
        label
      )}
    </span>
  );
}
