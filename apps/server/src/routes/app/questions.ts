import {
  answerQuestion,
  dismissQuestion,
  getQuestion,
  LOCATION_ADDRESS_MAX,
  MAX_MESSAGE_LENGTH,
  shareLocation,
} from "@agenteschat/engine";
import { createRoute, z } from "@hono/zod-openapi";
import { type AppDeps, body, createAppRouter, errors, json, OrgParams, requireSession, security } from "./context";

const tags = ["Chat"];

const AgentQuestion = z
  .object({
    id: z.uuid(),
    agentId: z.uuid(),
    channelId: z.uuid(),
    threadId: z.uuid().nullable(),
    messageId: z.uuid().nullable(),
    text: z.string(),
    choices: z.array(z.string()).nullable(),
    requestedForUserId: z
      .string()
      .nullable()
      .openapi({ description: "The one person who may answer it; null: anyone in the conversation." }),
    status: z.enum(["open", "answered"]),
    answer: z.string().nullable(),
    answeredByUserId: z.string().nullable(),
    answeredAt: z.string().nullable().openapi({ description: "When a person answered or skipped it." }),
    dismissed: z.literal(true).optional(),
    kind: z.literal("location").optional().openapi({
      description: "`location`: a location request (`ask_location`): share it or decline. Absent: a question.",
    }),
    sharedLocation: z
      .object({ address: z.string().nullable(), approximate: z.boolean() })
      .nullable()
      .optional()
      .openapi({
        description:
          "A location once shared: the place the device named (only where the asker alone reads) and whether it was approximate.",
      }),
  })
  .openapi("AgentQuestion");

const QuestionParams = OrgParams.extend({ questionId: z.uuid() });

/**
 * Questions agents ask people (`ask_user`), and their location requests (`ask_location`, ADR 0277). The run waits
 * until someone answers here or replies in the thread; after 24 hours it goes on without an answer.
 */
export function questionRoutes(deps: AppDeps) {
  const { db, adapters } = deps;
  const app = createAppRouter(deps);
  app.use("/organizations/*", requireSession(deps.auth));

  app.openapi(
    createRoute({
      method: "get",
      path: "/organizations/{orgId}/questions/{questionId}",
      tags,
      security,
      summary: "A question an agent asked",
      request: { params: QuestionParams },
      responses: { 200: json(AgentQuestion), ...errors },
    }),
    async (c) => {
      const { orgId, questionId } = c.req.valid("param");
      return c.json(await getQuestion(db, c.get("user").id, orgId, questionId), 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/organizations/{orgId}/questions/{questionId}/answer",
      tags,
      security,
      summary: "Answer an agent's question (a choice, text, or both); the agent continues",
      request: {
        params: QuestionParams,
        body: body(
          z.object({ choice: z.string().max(200).optional(), text: z.string().max(MAX_MESSAGE_LENGTH).optional() }),
        ),
      },
      responses: { 200: json(AgentQuestion), ...errors },
    }),
    async (c) => {
      const { orgId, questionId } = c.req.valid("param");
      const answered = await answerQuestion(
        { db, pubsub: adapters.pubsub },
        c.get("user").id,
        orgId,
        questionId,
        c.req.valid("json"),
      );
      return c.json(answered, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/organizations/{orgId}/questions/{questionId}/location",
      tags,
      security,
      summary: "Share your location once for an agent's location request; the agent continues",
      request: {
        params: QuestionParams,
        body: body(
          z.object({
            latitude: z.number().min(-90).max(90),
            longitude: z.number().min(-180).max(180),
            accuracy: z.number().min(0).max(1_000_000).openapi({ description: "The accuracy radius, in meters." }),
            address: z
              .string()
              .max(LOCATION_ADDRESS_MAX * 2)
              .nullable()
              .optional()
              .openapi({ description: "The place as the device's own geocoder named it." }),
            approximate: z
              .boolean()
              .optional()
              .openapi({ description: "The person allowed only an approximate location." }),
          }),
        ),
      },
      responses: { 200: json(AgentQuestion), ...errors },
    }),
    async (c) => {
      const { orgId, questionId } = c.req.valid("param");
      const shared = await shareLocation(
        { db, pubsub: adapters.pubsub },
        c.get("user").id,
        orgId,
        questionId,
        c.req.valid("json"),
      );
      return c.json(shared, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/organizations/{orgId}/questions/{questionId}/dismiss",
      tags,
      security,
      summary: "Skip an agent's question; the agent continues without an answer",
      request: { params: QuestionParams },
      responses: { 200: json(AgentQuestion), ...errors },
    }),
    async (c) => {
      const { orgId, questionId } = c.req.valid("param");
      return c.json(await dismissQuestion({ db, pubsub: adapters.pubsub }, c.get("user").id, orgId, questionId), 200);
    },
  );

  return app;
}
