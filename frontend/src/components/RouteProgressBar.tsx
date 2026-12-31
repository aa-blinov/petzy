export function RouteProgressBar({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div className="route-progress" aria-hidden="true">
      <div className="route-progress__bar" />
    </div>
  );
}
