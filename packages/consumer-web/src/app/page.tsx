import { ConsumerApp } from "../features/consumer-app";
export const dynamic = "force-dynamic";
export default function Page() {
  return (
    <ConsumerApp
      practiceEnabled={process.env.CONSUMER_ENVIRONMENT === "sandbox"}
    />
  );
}
