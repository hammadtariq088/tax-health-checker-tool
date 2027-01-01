import Checker from "./Checker";
import { processingMode, retentionHours } from "../lib/config";
export const dynamic = "force-dynamic";
export default function Page() {
  return <Checker mode={processingMode()} hours={retentionHours()} />;
}
