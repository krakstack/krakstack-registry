import { generateKubernetesTypes } from "./generate-kubernetes-types";
import { runTypeGeneration } from "./run-type-generation";

runTypeGeneration("kubernetes-types", generateKubernetesTypes);
