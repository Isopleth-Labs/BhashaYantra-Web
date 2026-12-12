/** Only the Deno surface used by the reviewed source. Runtime verification is separate. */
interface DenoHttpClient {
  close(): void;
}

declare const Deno: {
  readonly env: { get(name: string): string | undefined };
  readonly createHttpClient?: (options: {
    proxy: { url: string; basicAuth: { username: string; password: string } };
  }) => DenoHttpClient;
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};
