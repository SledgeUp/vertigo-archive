import type {
  Config,
  MarketEvent,
  Position,
  Quote,
  Squad,
  Leg,
  Address,
} from "@vertigo/interfaces";
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export function createClient(base = "") {
  async function request<T>(
    path: string,
    body?: unknown,
    method?: string,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(base + path, {
        method: method ?? (body === undefined ? "GET" : "POST"),
        credentials: "include",
        headers:
          body === undefined
            ? undefined
            : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(
        "BACKEND_UNAVAILABLE",
        "The backend is unavailable. Your wallet has not been charged.",
        503,
      );
    }
    if (!response.headers.get("content-type")?.includes("application/json"))
      throw new ApiError(
        "BACKEND_UNAVAILABLE",
        "The backend is restarting or unavailable. Please try again.",
        response.status || 503,
      );
    const data = await response.json();
    if (!response.ok)
      throw new ApiError(
        data.error?.code ?? "REQUEST_FAILED",
        data.error?.message ?? "Request failed",
        response.status,
      );
    return data as T;
  }
  return {
    request,
    config: () => request<Config>("/api/config"),
    markets: (engineId: string) =>
      request<MarketEvent[]>(
        `/api/markets?engine=${encodeURIComponent(engineId)}`,
      ),
    squad: () => request<Squad>("/api/squads/mumbai"),
    quote: (engineId: string, legs: Leg[], budget: string) =>
      request<Quote>("/api/quote", { engineId, legs, budget }),
    positions: (owner: Address) =>
      request<Position[]>(`/api/positions/${owner}`),
    demoVerify: () =>
      request<{ wallet: Address; verified: boolean }>("/api/demo/identity", {}),
    demoTrade: (quoteId: string) =>
      request<Position>("/api/demo/trade", { quoteId }),
    demoResolve: () => request("/api/demo/resolve", {}),
    demoClaim: (positionId: string) =>
      request<Position>("/api/demo/claim", { positionId }),
  };
}
