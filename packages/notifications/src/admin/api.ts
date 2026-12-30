// Host-authorized notifications administration.
import { Context } from "effect";
import { TableQuery, tablePage } from "./table.schema.js";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  OpenApi,
  HttpApiMiddleware,
} from "effect/http-api";

import {
  Contact,
  ContactPage,
  ContactParams,
  ContactListQuery,
  CreateContact,
  UpdateContact,
  EmailConsentChange,
  EmailConsentEvent,
  ConsentEventPage,
  ConsentEventListQuery,
  SendNotFound,
  SendConflict,
  SendValidationError,
} from "./schema.js";

export class CurrentSendAdmin extends Context.Service<
  CurrentSendAdmin,
  { readonly reference: string }
>()("@krak-stack/send/CurrentSendAdmin") {}

// Deliberately no default implementation: the host must authorize every request.
export class SendAdmin extends HttpApiMiddleware.Service<
  SendAdmin,
  { provides: CurrentSendAdmin }
>()("@krak-stack/send/SendAdmin", {
  error: [HttpApiError.Unauthorized, HttpApiError.Forbidden],
}) {}

export const SendAdminGroup = HttpApiGroup.make("send")
  .annotate(OpenApi.Title, "Contacts")
  .annotate(
    OpenApi.Description,
    "Manage notification recipients and their email consent history.",
  )
  .add(
    HttpApiEndpoint.get("contactsTable", "/tables/contacts", {
      query: TableQuery,
      success: tablePage(Contact, "NotificationContactsTablePage"),
      error: [SendValidationError, HttpApiError.InternalServerError],
    })
      .annotate(OpenApi.Summary, "Browse contacts")
      .annotate(
        OpenApi.Description,
        "Return contact rows for the requested table page and filters.",
      ),
  )
  .add(
    HttpApiEndpoint.get("consentTable", "/contacts/:id/consent-table", {
      params: ContactParams,
      query: TableQuery,
      success: tablePage(EmailConsentEvent, "NotificationConsentTablePage"),
      error: [
        SendNotFound,
        SendValidationError,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Browse consent history")
      .annotate(
        OpenApi.Description,
        "Return a table page of email consent changes for one contact.",
      ),
  )
  .add(
    HttpApiEndpoint.get("listContacts", "/contacts", {
      query: ContactListQuery,
      success: ContactPage,
      error: [SendValidationError, HttpApiError.InternalServerError],
    })
      .annotate(OpenApi.Summary, "List contacts")
      .annotate(
        OpenApi.Description,
        "Return a page of contacts matching the list query.",
      ),
  )
  .add(
    HttpApiEndpoint.post("createContact", "/contacts", {
      payload: CreateContact,
      success: Contact,
      error: [
        SendConflict,
        SendNotFound,
        SendValidationError,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Create a contact")
      .annotate(
        OpenApi.Description,
        "Save a new notification recipient and return the contact record.",
      ),
  )
  .add(
    HttpApiEndpoint.get("getContact", "/contacts/:id", {
      params: ContactParams,
      success: Contact,
      error: [
        SendNotFound,
        SendValidationError,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Get a contact")
      .annotate(
        OpenApi.Description,
        "Look up a notification recipient by contact ID.",
      ),
  )
  .add(
    HttpApiEndpoint.put("updateContact", "/contacts/:id", {
      params: ContactParams,
      payload: UpdateContact,
      success: Contact,
      error: [
        SendNotFound,
        SendValidationError,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Update a contact")
      .annotate(
        OpenApi.Description,
        "Save changes to the specified contact and return the updated record.",
      ),
  )
  .add(
    HttpApiEndpoint.post("recordEmailConsent", "/contacts/:id/email-consent", {
      params: ContactParams,
      payload: EmailConsentChange,
      success: EmailConsentEvent,
      error: [
        SendNotFound,
        SendConflict,
        SendValidationError,
        HttpApiError.InternalServerError,
      ],
    })
      .annotate(OpenApi.Summary, "Record email consent")
      .annotate(
        OpenApi.Description,
        "Append a consent change to the contact's email history.",
      ),
  )
  .add(
    HttpApiEndpoint.get(
      "listEmailConsentEvents",
      "/contacts/:id/email-consent",
      {
        params: ContactParams,
        query: ConsentEventListQuery,
        success: ConsentEventPage,
        error: [
          SendNotFound,
          SendValidationError,
          HttpApiError.InternalServerError,
        ],
      },
    )
      .annotate(OpenApi.Summary, "List email consent events")
      .annotate(
        OpenApi.Description,
        "Retrieve a page of consent events for the specified contact.",
      ),
  )
  .prefix("/send")
  .middleware(SendAdmin);

export const SendAdminApi = HttpApi.make("SendAdminApi")
  .annotate(OpenApi.Title, "Notification contacts API")
  .annotate(
    OpenApi.Description,
    "Administer contacts and track changes to email consent.",
  )
  .add(SendAdminGroup)
  .prefix("/api");
