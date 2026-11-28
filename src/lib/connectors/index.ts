import { clickupConnector } from "@/lib/connectors/clickup";
import { firefliesConnector } from "@/lib/connectors/fireflies";
import { slackConnector } from "@/lib/connectors/slack";
import type { Connector } from "@/lib/connectors/types";

export const stubConnectors: Connector[] = [slackConnector, firefliesConnector, clickupConnector];

export function getStubConnector(platform: string) {
  return stubConnectors.find((connector) => connector.platform === platform) ?? null;
}
