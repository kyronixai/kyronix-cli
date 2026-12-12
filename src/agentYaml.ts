import fs from "node:fs/promises";
import YAML from "yaml";
import type { BuiltinAgentGroup, BuiltinToolCatalogItem, CreateToolInput } from "./api.js";

export interface AgentToolParameterSpec {
  type?: string;
  description?: string;
  required?: boolean;
}

export interface AgentToolSpec {
  name: string;
  description?: string;
  parameters?: Record<string, AgentToolParameterSpec>;
  disabled?: boolean;
}

export interface InbuiltToolRef {
  name: string;
  sourceAgent?: string;
  disabled?: boolean;
}

export interface AgentYamlSpec {
  name: string;
  description?: string;
  inbuiltTools: InbuiltToolRef[];
  tools: AgentToolSpec[];
}

function parseCustomToolList(rawList: unknown[], labelPrefix: string): AgentToolSpec[] {
  const parsed: AgentToolSpec[] = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`Invalid agent.yml: ${labelPrefix}[${i}] must be a mapping.`);
    }
    const toolRec = item as Record<string, unknown>;
    if (typeof toolRec.name !== "string" || toolRec.name.trim() === "") {
      throw new Error(`Invalid agent.yml: ${labelPrefix}[${i}].name must be a non-empty string.`);
    }
    if (toolRec.description !== undefined && typeof toolRec.description !== "string") {
      throw new Error(`Invalid agent.yml: ${labelPrefix}[${i}].description must be a string.`);
    }
    if (
      toolRec.parameters !== undefined &&
      (typeof toolRec.parameters !== "object" ||
        toolRec.parameters === null ||
        Array.isArray(toolRec.parameters))
    ) {
      throw new Error(`Invalid agent.yml: ${labelPrefix}[${i}].parameters must be a mapping.`);
    }

    parsed.push({
      name: toolRec.name.trim(),
      description:
        typeof toolRec.description === "string" ? toolRec.description.trim() : undefined,
      parameters: toolRec.parameters as Record<string, AgentToolParameterSpec> | undefined,
      disabled: Boolean(toolRec.disabled),
    });
  }
  return parsed;
}

function parseInbuiltToolList(rawList: unknown[], labelPrefix: string): InbuiltToolRef[] {
  const parsed: InbuiltToolRef[] = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (typeof item === "string") {
      const name = item.trim();
      if (!name) {
        throw new Error(`Invalid agent.yml: ${labelPrefix}[${i}] must be a non-empty string.`);
      }
      parsed.push({ name, disabled: false });
      continue;
    }
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      if (typeof rec.name !== "string" || rec.name.trim() === "") {
        throw new Error(`Invalid agent.yml: ${labelPrefix}[${i}].name must be a non-empty string.`);
      }
      if (rec.sourceAgent !== undefined && typeof rec.sourceAgent !== "string") {
        throw new Error(`Invalid agent.yml: ${labelPrefix}[${i}].sourceAgent must be a string.`);
      }
      parsed.push({
        name: rec.name.trim(),
        sourceAgent: typeof rec.sourceAgent === "string" ? rec.sourceAgent.trim() : undefined,
        disabled: Boolean(rec.disabled),
      });
      continue;
    }
    throw new Error(
      `Invalid agent.yml: ${labelPrefix}[${i}] must be a tool name string or { name } mapping.`,
    );
  }
  return parsed;
}

export function parseAgentYaml(raw: string): AgentYamlSpec {
  const doc = YAML.parse(raw) as unknown;
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("Invalid agent.yml: expected a YAML mapping at the root.");
  }

  const record = doc as Record<string, unknown>;
  if (typeof record.name !== "string" || record.name.trim() === "") {
    throw new Error("Invalid agent.yml: 'name' must be a non-empty string.");
  }

  let description: string | undefined;
  if (record.description !== undefined) {
    if (typeof record.description !== "string") {
      throw new Error("Invalid agent.yml: 'description' must be a string.");
    }
    description = record.description.trim();
  }

  let inbuiltTools: InbuiltToolRef[] = [];
  let tools: AgentToolSpec[] = [];

  if (record.tools !== undefined) {
    if (Array.isArray(record.tools)) {
      tools = parseCustomToolList(record.tools, "tools");
    } else if (typeof record.tools === "object" && record.tools !== null) {
      const toolsObj = record.tools as Record<string, unknown>;
      const rawInbuilt = toolsObj.inbuilt ?? toolsObj.builtin;
      if (rawInbuilt !== undefined) {
        if (!Array.isArray(rawInbuilt)) {
          throw new Error("Invalid agent.yml: 'tools.inbuilt' must be a list of tool names.");
        }
        inbuiltTools = parseInbuiltToolList(rawInbuilt, "tools.inbuilt");
      }

      const rawCustom = toolsObj.custom ?? toolsObj.items;
      if (rawCustom !== undefined) {
        if (!Array.isArray(rawCustom)) {
          throw new Error("Invalid agent.yml: 'tools.custom' must be a list of tool definitions.");
        }
        tools = parseCustomToolList(rawCustom, "tools.custom");
      }
    } else {
      throw new Error(
        "Invalid agent.yml: 'tools' must be a mapping ({ inbuilt, custom }) or a list.",
      );
    }
  }

  return {
    name: record.name.trim(),
    description,
    inbuiltTools,
    tools,
  };
}

export async function readAgentYamlFile(filePath: string): Promise<AgentYamlSpec> {
  const raw = await fs.readFile(filePath, "utf8");
  return parseAgentYaml(raw);
}

export function toCreateToolInputs(spec: AgentYamlSpec): CreateToolInput[] {
  return spec.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    params: Object.keys(tool.parameters ?? {}),
    disabled: Boolean(tool.disabled),
    isBuiltin: false,
  }));
}

function findInCatalog(
  catalog: BuiltinAgentGroup[],
  name: string,
  sourceAgent?: string,
): BuiltinToolCatalogItem | undefined {
  const lowerName = name.toLowerCase();
  if (sourceAgent) {
    const lowerSource = sourceAgent.toLowerCase();
    for (const group of catalog) {
      if (group.agentSlug.toLowerCase() !== lowerSource) continue;
      const match = group.tools.find((t) => t.name.toLowerCase() === lowerName);
      if (match) return match;
    }
  }
  for (const group of catalog) {
    const match = group.tools.find((t) => t.name.toLowerCase() === lowerName);
    if (match) return match;
  }
  return undefined;
}

export function resolveToolInputs(
  spec: AgentYamlSpec,
  catalog: BuiltinAgentGroup[],
): CreateToolInput[] {
  const resolved: CreateToolInput[] = [];
  const seen = new Set<string>();

  for (const ref of spec.inbuiltTools) {
    const item = findInCatalog(catalog, ref.name, ref.sourceAgent);
    if (!item) {
      const available = Array.from(
        new Set(catalog.flatMap((g) => g.tools.map((t) => t.name))),
      ).join(", ");
      throw new Error(
        `Unknown inbuilt tool '${ref.name}' in agent.yml.${available ? ` Available inbuilt tools: ${available}` : ""}`,
      );
    }
    const key = item.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push({
      name: item.name,
      description: item.description,
      params: item.params ?? [],
      disabled: Boolean(ref.disabled),
      isBuiltin: true,
      sourceAgent: item.agentSlug,
    });
  }

  for (const tool of toCreateToolInputs(spec)) {
    const key = tool.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push(tool);
  }

  return resolved;
}
