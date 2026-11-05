import { Suspense } from "react";
import { JoinClient } from "../../components/JoinClient";

export default function JoinPage() {
  return (
    <Suspense fallback={<div className="center card">Loading invite…</div>}>
      <JoinClient />
    </Suspense>
  );
}
