// Host-authorized notification campaigns.
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiError,
  HttpApiGroup,
  OpenApi,
} from "effect/http-api";
import { SendAdmin } from "./api.js";
import { TableQuery, tablePage } from "./table.schema.js";
import {
  Campaign,
  CampaignAction,
  CampaignPage,
  CampaignReport,
  CampaignSafetyError,
  CampaignSchedulePayload,
  ContactListQuery,
  ContactParams,
  CreateCampaign,
  SendConflict,
  SendNotFound,
  SendValidationError,
} from "./schema.js";

const errors = [
  SendConflict,
  SendNotFound,
  SendValidationError,
  CampaignSafetyError,
  HttpApiError.InternalServerError,
];
export const SendCampaignGroup = HttpApiGroup.make("sendCampaigns")
  .annotate(OpenApi.Title, "Campaigns")
  .annotate(
    OpenApi.Description,
    "Manage campaign schedules, lifecycle actions and reports.",
  )
  .add(
    HttpApiEndpoint.get("table", "/tables/campaigns", {
      query: TableQuery,
      success: tablePage(Campaign, "NotificationCampaignTablePage"),
      error: errors,
    })
      .annotate(OpenApi.Summary, "Browse campaigns")
      .annotate(
        OpenApi.Description,
        "Return campaign rows for the requested table page and filters.",
      ),
  )
  .add(
    HttpApiEndpoint.get("list", "/campaigns", {
      query: ContactListQuery,
      success: CampaignPage,
      error: errors,
    })
      .annotate(OpenApi.Summary, "List campaigns")
      .annotate(
        OpenApi.Description,
        "Return a page of campaigns matching the list query.",
      ),
  )
  .add(
    HttpApiEndpoint.post("create", "/campaigns", {
      payload: CreateCampaign,
      success: Campaign,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Create a campaign")
      .annotate(
        OpenApi.Description,
        "Save a new campaign and return its details.",
      ),
  )
  .add(
    HttpApiEndpoint.get("get", "/campaigns/:id", {
      params: ContactParams,
      success: Campaign,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Get a campaign")
      .annotate(OpenApi.Description, "Retrieve campaign details by ID."),
  )
  .add(
    HttpApiEndpoint.get("report", "/campaigns/:id/report", {
      params: ContactParams,
      success: CampaignReport,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Get a campaign report")
      .annotate(
        OpenApi.Description,
        "Retrieve delivery results for the selected campaign.",
      ),
  )
  .add(
    HttpApiEndpoint.post("schedule", "/campaigns/:id/schedule", {
      params: ContactParams,
      payload: CampaignSchedulePayload,
      success: Campaign,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Schedule a campaign")
      .annotate(
        OpenApi.Description,
        "Set the sending schedule for the specified campaign.",
      ),
  )
  .add(
    HttpApiEndpoint.post("transition", "/campaigns/:id/transition", {
      params: ContactParams,
      payload: CampaignAction,
      success: Campaign,
      error: errors,
    })
      .annotate(OpenApi.Summary, "Change campaign state")
      .annotate(
        OpenApi.Description,
        "Apply the requested lifecycle action and return the updated campaign.",
      ),
  )
  .prefix("/send")
  .middleware(SendAdmin);
export const SendCampaignApi = HttpApi.make("SendCampaignApi")
  .annotate(OpenApi.Title, "Notification campaigns API")
  .annotate(
    OpenApi.Description,
    "Create and schedule campaigns and review their results.",
  )
  .add(SendCampaignGroup)
  .prefix("/api");
