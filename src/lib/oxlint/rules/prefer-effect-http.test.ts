import { tester } from "../test-utils";
import { preferEffectHttp } from "./prefer-effect-http";

tester.run("prefer-effect-http", preferEffectHttp, {
  valid: ["client.fetch(url)", "const read = (fetch) => fetch(url)"],
  invalid: [{ code: "fetch(url)", errors: [/HttpClient/] }],
});
