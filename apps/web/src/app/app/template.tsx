/** Remounts on every app navigation so each screen fades up into place (respects reduced motion). */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="screen-in">{children}</div>;
}
