import { MdLinearProgress } from './md';

export function RouteProgressBar({ active }: { active: boolean }) {
  if (!active) return null;
  return <MdLinearProgress indeterminate className="route-progress" aria-hidden="true" />;
}
