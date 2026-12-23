import { DEMO_LINKS } from "./config";

export function DemoBanner() {
  const linkClass = "underline underline-offset-2 hover:text-amber-100";
  return (
    <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-sm text-amber-300">
      Demo with sample data. No live traffic is analysed and changes reset on
      reload.{" "}
      <a href={DEMO_LINKS.video} className={linkClass}>
        Watch the video
      </a>
      {" · "}
      <a href={DEMO_LINKS.code} className={linkClass}>
        View the code
      </a>
    </div>
  );
}
