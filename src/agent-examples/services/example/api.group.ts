import { Schema } from "effect";
import {
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  OpenApi,
} from "effect/http-api";
import { AuthMiddleware } from "@krak-stack/auth/server";

import {
  CreateExample,
  ExampleIdParams,
  ExampleSchema,
  UpdateExample,
} from "./schema";

export const ExamplesApiGroup = HttpApiGroup.make("examples")
  .annotate(OpenApi.Title, "Examples")
  .annotate(
    OpenApi.Description,
    "Manage example records for the signed-in user.",
  )
  .add(
    HttpApiEndpoint.get("listExamples", "/examples", {
      success: Schema.Array(ExampleSchema),
      error: [HttpApiError.Unauthorized, HttpApiError.InternalServerError],
    })
      .annotate(OpenApi.Summary, "List examples")
      .annotate(
        OpenApi.Description,
        "Return all examples visible to the signed-in user.",
      ),
  )
  .add(
    HttpApiEndpoint.post("createExample", "/examples", {
      payload: CreateExample,
      success: ExampleSchema,
      error: [HttpApiError.Unauthorized, HttpApiError.InternalServerError],
    })
      .annotate(OpenApi.Summary, "Create an example")
      .annotate(
        OpenApi.Description,
        "Save a new example and return the stored record.",
      ),
  )
  .add(
    HttpApiEndpoint.get("getExample", "/examples/:id", {
      params: ExampleIdParams,
      success: ExampleSchema,
      error: [
        HttpApiError.Unauthorized,
        HttpApiError.NotFound,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Get an example")
      .annotate(OpenApi.Description, "Look up one example by its ID."),
  )
  .add(
    HttpApiEndpoint.patch("updateExample", "/examples/:id", {
      params: ExampleIdParams,
      payload: UpdateExample,
      success: ExampleSchema,
      error: [
        HttpApiError.Unauthorized,
        HttpApiError.NotFound,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Update an example")
      .annotate(
        OpenApi.Description,
        "Apply the supplied changes and return the updated record.",
      ),
  )
  .add(
    HttpApiEndpoint.delete("deleteExample", "/examples/:id", {
      params: ExampleIdParams,
      success: ExampleSchema,
      error: [
        HttpApiError.Unauthorized,
        HttpApiError.NotFound,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Delete an example")
      .annotate(
        OpenApi.Description,
        "Remove the example identified by the path parameter.",
      ),
  )
  .middleware(AuthMiddleware);
