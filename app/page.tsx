import Checker from "./Checker";
import { processingMode, retentionHours } from "../lib/config";
export const dynamic = "force-dynamic";
export default function Page() {
  return (
    <Checker
      mode={processingMode()}
      hours={retentionHours()}
      demo={process.env.NODE_ENV === "development"}
    />
  );
}
