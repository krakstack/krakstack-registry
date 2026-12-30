import {
  Config,
  Context,
  Effect,
  Layer,
  Schema,
  Semaphore,
  Stream,
} from "effect";
import { Socket } from "effect/socket";

export type ClamAVVerdict =
  | { readonly _tag: "Clean" }
  | { readonly _tag: "Detected"; readonly signature: string }
  | { readonly _tag: "Unscannable" };

export class ClamAVError extends Schema.TaggedError<
  ClamAVError,
  { readonly brand: unique symbol }
>()("ClamAVError", {
  reason: Schema.Literals([
    "Unavailable",
    "Timeout",
    "InvalidReply",
    "ScanFailed",
  ]),
}) {}

type Endpoint = { readonly host: string; readonly port: number };
export class ClamAVTransport extends Context.Service<
  ClamAVTransport,
  (endpoint: Endpoint) => Effect.Effect<Socket.Socket, Socket.SocketError>
>()("krak-stack/ClamAVTransport") {}

const defaultMaxBytes = 100 * 1024 * 1024;
const ScanLimit = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 5_000_000_000 }),
).annotate({ identifier: "ClamAVScanLimit" });
const ScanTimeout = Schema.Int.check(Schema.isGreaterThan(0)).annotate({
  identifier: "ClamAVScanTimeoutSeconds",
});
type Options = Endpoint & {
  readonly maxScanBytes?: number;
  readonly timeoutSeconds?: number;
};
type ScanInput = {
  readonly stream: Stream.Stream<Uint8Array, ClamAVError>;
  readonly byteSize: number;
};

const request = (
  connect: ClamAVTransport["Service"],
  endpoint: Endpoint,
  input?: ScanInput,
  timeoutSeconds = 60,
) =>
  Effect.gen(function* () {
    const socket = yield* connect(endpoint);
    const pull = yield* Socket.readerBytes(socket);
    const writer = yield* socket.writer;

    let sent = input === undefined;
    const send = Effect.gen(function* () {
      if (!input) return yield* writer.write("zPING\0");
      yield* writer.write("zINSTREAM\0");
      let total = 0;
      yield* Stream.runForEach(input.stream, (bytes) =>
        Effect.gen(function* () {
          total += bytes.length;
          if (total > input.byteSize)
            return yield* new ClamAVError({ reason: "ScanFailed" });
          for (let offset = 0; offset < bytes.length;) {
            const size = Math.min(64 * 1024, bytes.length - offset);
            const frame = new Uint8Array(4 + size);
            new DataView(frame.buffer).setUint32(0, size);
            frame.set(bytes.subarray(offset, offset + size), 4);
            yield* writer.write(frame);
            offset += size;
          }
        }),
      );
      if (total !== input.byteSize)
        return yield* new ClamAVError({ reason: "ScanFailed" });
      sent = true;
      yield* writer.write(new Uint8Array(4));
    });

    const reply = new Uint8Array(4096);
    let length = 0;
    const read = Effect.gen(function* () {
      while (true) {
        for (const chunk of yield* pull) {
          if (length + chunk.length > reply.length)
            return yield* new ClamAVError({ reason: "InvalidReply" });
          reply.set(chunk, length);
          length += chunk.length;
        }
      }
    }).pipe(
      Effect.catchReason("SocketError", "SocketCloseError", () => Effect.void),
    );
    // Send and receive concurrently: clamd may reject an upload before it ends.
    yield* Effect.raceFirst(read, send.pipe(Effect.andThen(Effect.never)));
    const end = reply.subarray(0, length).indexOf(0);
    if (end < 0 || end !== length - 1)
      return yield* new ClamAVError({
        reason: length ? "InvalidReply" : "Unavailable",
      });
    const line = new TextDecoder().decode(reply.subarray(0, end));
    if (!sent && line === "stream: OK")
      return yield* new ClamAVError({ reason: "InvalidReply" });
    return line;
  }).pipe(
    Effect.withSpan("ClamAV.request"),
    Effect.scoped,
    Effect.catchTag("SocketError", () =>
      Effect.fail(new ClamAVError({ reason: "Unavailable" })),
    ),
    Effect.timeoutOrElse({
      duration: `${timeoutSeconds} seconds`,
      orElse: () => Effect.fail(new ClamAVError({ reason: "Timeout" })),
    }),
  );

// Keep the published ping() method compatible with existing hosts.
// oxlint-disable-next-line effecttsgo/lazy-effect
export class ClamAV extends Context.Service<
  ClamAV,
  {
    readonly scan: (input: {
      readonly bytes: Uint8Array;
    }) => Effect.Effect<ClamAVVerdict, ClamAVError>;
    readonly scanStream?: (
      input: ScanInput,
    ) => Effect.Effect<ClamAVVerdict, ClamAVError>;
    readonly maxScanBytes?: number;
    readonly ping: () => Effect.Effect<void, ClamAVError>;
  }
>()("krak-stack/ClamAV") {
  static readonly layerWith = (endpoint: Options) =>
    Layer.effect(this, ClamAV.make(endpoint));

  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const host = yield* Config.schema(Schema.NonEmptyString, "CLAMAV_HOST");
      const port = yield* Config.Port("CLAMAV_PORT").pipe(
        Config.withDefault(3310),
      );
      const maxScanBytes = yield* Config.schema(
        ScanLimit,
        "CLAMAV_MAX_SCAN_BYTES",
      ).pipe(Config.withDefault(defaultMaxBytes));
      const timeoutSeconds = yield* Config.schema(
        ScanTimeout,
        "CLAMAV_TIMEOUT_SECONDS",
      ).pipe(Config.withDefault(60));
      return yield* ClamAV.make({ host, port, maxScanBytes, timeoutSeconds });
    }),
  );

  static readonly layerTest = (service: ClamAV["Service"]) =>
    Layer.succeed(this, service);

  private static readonly make = ({
    maxScanBytes = defaultMaxBytes,
    timeoutSeconds = 60,
    ...endpoint
  }: Options) =>
    Effect.gen(function* () {
      yield* Schema.decodeEffect(ScanLimit)(maxScanBytes);
      yield* Schema.decodeEffect(ScanTimeout)(timeoutSeconds);
      const connect = yield* ClamAVTransport;
      const semaphore = yield* Semaphore.make(2);
      const scanStream = Effect.fn("ClamAV.scanStream")(function* (
        input: ScanInput,
      ) {
        if (
          !Schema.is(ScanLimit)(input.byteSize) ||
          input.byteSize > maxScanBytes
        )
          return { _tag: "Unscannable" } as const;
        const line = yield* semaphore.withPermit(
          request(connect, endpoint, input, timeoutSeconds),
        );
        if (line === "stream: OK") return { _tag: "Clean" } as const;
        if (/^INSTREAM size limit exceeded\.? ERROR$/.test(line))
          return { _tag: "Unscannable" } as const;
        const match = /^stream: ([^\r\n]+) FOUND$/.exec(line);
        if (match) {
          const signature = match[1];
          if (
            /^Heuristics\.(Limits\.Exceeded|Encrypted)(?:\.|$)/.test(signature)
          ) {
            return { _tag: "Unscannable" } as const;
          }
          return { _tag: "Detected", signature } as const;
        }
        return yield* new ClamAVError({
          reason: line.endsWith(" ERROR") ? "ScanFailed" : "InvalidReply",
        });
      });
      const ping = Effect.fn("ClamAV.ping")(function* () {
        if ((yield* request(connect, endpoint)) !== "PONG") {
          return yield* new ClamAVError({ reason: "InvalidReply" });
        }
      });
      const scan = ({ bytes }: { readonly bytes: Uint8Array }) =>
        scanStream({ stream: Stream.succeed(bytes), byteSize: bytes.length });
      return { scan, scanStream, maxScanBytes, ping };
    });
}
