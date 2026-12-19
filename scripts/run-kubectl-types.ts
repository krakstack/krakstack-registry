import { generateKubectlTypes } from "./generate-kubectl-types";
import { runTypeGeneration } from "./run-type-generation";

runTypeGeneration("kubectl-types", generateKubectlTypes);
