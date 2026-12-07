"use server";

import { revalidatePath } from "next/cache";
import {
  deleteWebhookAction,
  pingWebhookAction,
  redeliverAction,
  rollSecretAction,
  saveWebhookAction,
  setWebhookActiveAction,
  setWebhookOptionsAction,
  updateTriggersAction,
  type WebhookActionState,
} from "./actions";

/**
 * The old team page's webhook actions, kept until its webhooks panel goes: each is the admin
 * action for the team's scope (admins only, checked there), then refreshes the team page.
 */

const refresh = (teamId: string): void => revalidatePath(`/teams/${teamId}`);

export async function createTeamWebhookAction(teamId: string, prev: WebhookActionState, formData: FormData): Promise<WebhookActionState> {
  formData.set("scope", `team:${teamId}`);
  const state = await saveWebhookAction(null, prev, formData);
  refresh(teamId);
  return state;
}

export async function setTeamWebhookActiveAction(teamId: string, id: string, active: boolean): Promise<void> {
  await setWebhookActiveAction(id, active);
  refresh(teamId);
}

export async function updateTeamTriggersAction(teamId: string, id: string, prev: WebhookActionState, formData: FormData): Promise<WebhookActionState> {
  const state = await updateTriggersAction(id, prev, formData);
  refresh(teamId);
  return state;
}

export async function deleteTeamWebhookAction(teamId: string, id: string): Promise<void> {
  await deleteWebhookAction(id);
  refresh(teamId);
}

export async function rollTeamSecretAction(teamId: string, id: string, prev: WebhookActionState): Promise<WebhookActionState> {
  return rollSecretAction(id, prev);
}

export async function pingTeamWebhookAction(teamId: string, id: string, prev: WebhookActionState): Promise<WebhookActionState> {
  const state = await pingWebhookAction(id, prev);
  refresh(teamId);
  return state;
}

export async function redeliverTeamAction(teamId: string, deliveryId: string): Promise<void> {
  await redeliverAction(deliveryId);
  refresh(teamId);
}

export async function setTeamWebhookOptionsAction(teamId: string, id: string, prev: WebhookActionState, formData: FormData): Promise<WebhookActionState> {
  const state = await setWebhookOptionsAction(id, prev, formData);
  refresh(teamId);
  return state;
}
