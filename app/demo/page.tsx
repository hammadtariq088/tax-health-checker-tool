import { notFound } from "next/navigation";
import Demo from "../results/Demo";
export default function DemoPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Demo />;
}
