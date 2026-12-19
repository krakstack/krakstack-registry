import { generateHelmTypes } from "./generate-helm-types";
import { runTypeGeneration } from "./run-type-generation";

runTypeGeneration("helm-types", generateHelmTypes);
