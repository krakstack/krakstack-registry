import { Context, type Effect, type Redacted } from "effect";

// Match the SDK's structural Effect services without requiring the optional
// peer to resolve the type declarations of a bucket-only Assets application.
interface SigningCredentials {
  readonly accessKeyId: Redacted.Redacted<string>;
  readonly secretAccessKey: Redacted.Redacted<string>;
  readonly sessionToken: Redacted.Redacted<string> | undefined;
  readonly region: string;
  readonly expiration?: number;
}
export class S3Credentials extends Context.Service<
  S3Credentials,
  Effect.Effect<SigningCredentials>
>()("AWS::Credentials") {}
export class S3Endpoint extends Context.Service<
  S3Endpoint,
  Effect.Effect<string | undefined>
>()("AWS::Endpoint") {}
