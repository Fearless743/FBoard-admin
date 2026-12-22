import { useEffect, useState, useCallback, useRef, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useForm, Controller } from "react-hook-form";
import {
  Loader2,
  Check,
  ChevronsUpDown,
  X,
  ArrowRight,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { pinyin } from "pinyin-pro";
import {
  saveServer,
  fetchGroups,
  fetchRoutes,
  fetchProtocolTypes,
  fetchProtocolDefinitions,
  fetchMachines,
  getNodes,
  type Server,
  type ServerRoute,
  type ProtocolType,
  type ProtocolConfigField,
  type ProtocolDefinition,
} from "@/api/server";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { gbToBytes } from "@/lib/utils";
import { AdvancedSettingsDialog } from "./advanced-settings-dialog";
import { NetworkSettingsDialog } from "./network-settings-dialog";
import { VirtualNodeList } from "./virtual-node-list";


/** Radix Select 不允许 SelectItem value 为空字符串，用哨兵表示「无」 */
const SELECT_NONE = "__none__";

/** 将历史协议别名（如 v2ray / hysteria2）解析为当前规范协议类型 */
function resolveProtocolType(
  raw: string | undefined | null,
  defs: ProtocolDefinition[],
  types: ProtocolType[] = [],
): string {
  const value = raw || "";
  if (!value) return value;
  const lower = value.toLowerCase();
  const directDef = defs.find((d) => String(d.type).toLowerCase() === lower);
  if (directDef) return directDef.type;
  const directType = types.find((p) => String(p.type).toLowerCase() === lower);
  if (directType) return directType.type;
  const aliased = defs.find((d) =>
    (d.aliases || []).some((a) => String(a).toLowerCase() === lower),
  );
  return aliased?.type ?? value;
}

/** 判断 Laravel 规则字符串是否含无条件 required（required_if / required_with 不算星号） */
function isUnconditionallyRequired(rule: string | string[] | undefined | null): boolean {
  if (!rule) return false;
  const s = Array.isArray(rule) ? rule.join("|") : String(rule);
  return s
    .split("|")
    .map((p) => p.trim().toLowerCase())
    .some((p) => p === "required");
}

function FormField({
  label,
  required,
  optionalText,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  required?: boolean;
  optionalText?: string;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <Label className="text-sm">
        {label}
        {required ? <span className="ml-1 text-destructive">*</span> : null}
        {!required && optionalText ? (
          <span className="ml-1 text-sm font-normal text-muted-foreground">
            {optionalText}
          </span>
        ) : null}
      </Label>
      {children}
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-sm text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}


interface FormValues {
  id?: number;
  name: string;
  type: string;
  host: string;
  /** 连接端口：支持单端口或范围，如 443 / 10000-40000；新建时默认空 */
  port: string | number;
  /** 服务端口为单数字；新建时默认空 */
  server_port: number | string;
  rate: number;
  traffic_limit_gb: number;
  code: string;
  group_ids: number[];
  parent_id: number | null;
  machine_id: number | null;
  show: boolean;
  banned: boolean;
  tags: string;
  protocol_settings?: Record<string, any>;
  cert_config?: Record<string, any> | null;
  custom_outbounds?: any[] | null;
  custom_routes?: any[] | null;
  route_ids?: number[];
}

export function ServerFormDialog({
  open,
  onOpenChange,
  server,
  initialMachineId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  server: Server | null;
  initialMachineId?: number | null;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const { data: groupsData } = useQuery({
    queryKey: ["server", "groups"],
    queryFn: fetchGroups,
    enabled: open,
  });
  const groups: Array<{ id: number; name: string }> = groupsData || [];

  const { data: routesData } = useQuery({
    queryKey: ["server", "routes"],
    queryFn: fetchRoutes,
    enabled: open,
  });
  const routes: ServerRoute[] = routesData || [];

  const { data: protocolTypes = [] } = useQuery({
    queryKey: ["server", "protocol-types"],
    queryFn: fetchProtocolTypes,
    // 打开弹窗时以最新协议列表为准（插件启停后会变化）
    staleTime: 0,
    enabled: open,
  });

  const {
    data: protocolDefs = [],
    isPending: protocolDefsPending,
    isError: protocolDefsError,
    refetch: refetchProtocolDefs,
  } = useQuery({
    queryKey: ["server", "protocol-definitions"],
    queryFn: fetchProtocolDefinitions,
    // 禁止长缓存：避免启用新协议插件后弹窗仍用旧定义导致类型/配置加载为空
    staleTime: 0,
    enabled: open,
  });

  /** 部署服务器搜索（客户端拼音搜索） */
  const [machineSearch, setMachineSearch] = useState("");
  const [machineSelectOpen, setMachineSelectOpen] = useState(false);

  const { data: machinesRes = { data: [] } } = useQuery({
    queryKey: ["machines"],
    queryFn: () => fetchMachines(1, 1000),
    staleTime: 300000,
    enabled: open,
  });
  const allMachines: any[] = (machinesRes as any)?.data || [];

  const filteredMachines = useMemo(() => {
    const q = machineSearch.trim().toLowerCase();
    if (!q) return allMachines;
    return allMachines.filter((m) => {
      const name = (m.name ?? "").toLowerCase();
      // 原文匹配
      if (name.includes(q)) return true;
      // 拼音匹配：全拼和首字母
      const py = pinyin(name, { toneType: "none", type: "string" });
      if (py.includes(q)) return true;
      const pyFirst = pinyin(name, { pattern: "first", toneType: "none", type: "string" });
      if (pyFirst.replace(/\s/g, "").includes(q)) return true;
      return false;
    });
  }, [allMachines, machineSearch]);

  const { data: nodesData } = useQuery({
    // 使用独立 queryKey，避免管理页列表失效刷新时触发一次未过滤的 getNodes
    queryKey: ["server-form", "nodes"],
    queryFn: () => getNodes(),
    enabled: open,
  });
  const allNodes: any[] =
    (Array.isArray(nodesData) ? nodesData : (nodesData as any)?.data) ?? [];

  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: {
      name: "",
      type: "",
      host: "",
      port: "",
      server_port: "",
      rate: 1,
      traffic_limit_gb: 0,
      code: "",
      group_ids: [],
      parent_id: null,
      machine_id: null,
      show: true,
      banned: false,
      tags: "",
      cert_config: { cert_mode: "none" },
      custom_outbounds: null,
      custom_routes: null,
      route_ids: [],
    },
  });

  const selectedType = watch("type");
  // 历史节点可能保存别名（v2ray / hysteria2），按协议定义解析成规范类型
  const resolvedType = resolveProtocolType(
    selectedType,
    protocolDefs,
    protocolTypes,
  );
  const currentDef = protocolDefs.find((d) => d.type === resolvedType);
  const selectedProto = protocolTypes.find((p) => p.type === selectedType);

  /** 从协议定义递归收集 default，仅填充当前 protocol_settings 中缺失的键 */
  const applyProtocolDefaults = useCallback(
    (
      fields: Record<string, ProtocolConfigField>,
      current: Record<string, any> | undefined,
      prefix = "",
    ): Record<string, any> => {
      const next: Record<string, any> = { ...(current || {}) };
      for (const [key, field] of Object.entries(fields || {})) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (field.type === "object" && field.fields) {
          const nestedCurrent =
            next[key] && typeof next[key] === "object" && !Array.isArray(next[key])
              ? next[key]
              : {};
          next[key] = applyProtocolDefaults(field.fields, nestedCurrent, path);
          continue;
        }
        // 历史 anytls padding_scheme 等曾以 string[] 存储，统一成多行 string
        if (
          field.type === "string" &&
          Array.isArray(next[key])
        ) {
          next[key] = next[key].map((v: unknown) => String(v ?? "")).join("\n");
        }
        if (next[key] === undefined) {
          // 仅在缺失时写入定义 default；显式 null/"" 保留
          if (Object.prototype.hasOwnProperty.call(field, "default")) {
            next[key] = field.default;
          }
        }
      }
      return next;
    },
    [],
  );

  // 新建节点或切换协议类型时，用协议定义 default 填充 TLS / 传输协议等缺失项
  useEffect(() => {
    if (!open || !selectedType || !currentDef) return;
    // 编辑已有节点：reset() 已初始化 protocol_settings，跳过避免覆盖已保存值
    if (server) return;
    const current = watch("protocol_settings") || {};
    const merged = applyProtocolDefaults(
      currentDef.config_fields || {},
      current,
    );
    // 浅比较：有变化再 set，避免循环
    const changed =
      JSON.stringify(current) !== JSON.stringify(merged);
    if (changed) {
      setValue("protocol_settings", merged, { shouldDirty: !server });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedType, currentDef?.type]);

  // New Sudoku node: auto-generate master key pair and httpmask path_root when empty
  useEffect(() => {
    if (!open || server || selectedType !== "sudoku") return;
    let cancelled = false;
    const pub = watch("protocol_settings.master_public_key");
    const priv = watch("protocol_settings.master_private_key");
    if (!pub && !priv) {
      (async () => {
        try {
          const { generateSudokuKey } = await import("@/api/server");
          const res = await generateSudokuKey();
          if (cancelled) return;
          setValue("protocol_settings.master_public_key", res.master_public_key, {
            shouldDirty: true,
          });
          setValue(
            "protocol_settings.master_private_key",
            res.master_private_key,
            { shouldDirty: true },
          );
        } catch {
          // user can still click 一键生成
        }
      })();
    }
    // HTTPMask tunnel modes: auto-generate path_root like the official TUI (6-10 random chars).
    // merge 只填缺失键，不会覆盖这里写入的值。
    const maskMode = String(
      watch("protocol_settings.httpmask.mode") || "auto",
    );
    const pathRoot = watch("protocol_settings.httpmask.path_root");
    if (["stream", "poll", "auto", "ws"].includes(maskMode) && !pathRoot) {
      const alphabet =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
      const rnd = new Uint32Array(8);
      crypto.getRandomValues(rnd);
      let seg = "";
      for (let i = 0; i < 8; i++) seg += alphabet[rnd[i] % alphabet.length];
      setValue("protocol_settings.httpmask.path_root", seg, {
        shouldDirty: true,
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, server, selectedType]);

  const [tags, setTags] = useState<string[]>([]);
  const [inputVal, setInputVal] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const addTag = useCallback(() => {
    const t = inputVal.trim().replace(/,/g, "");
    if (t && !tags.includes(t)) {
      const next = [...tags, t];
      setTags(next);
      setValue("tags", next.join(","));
    }
    setInputVal("");
  }, [inputVal, tags, setValue]);

  useEffect(() => {
    if (open) {
      setMachineSearch("");
      const serverType = server
        ? resolveProtocolType(server.type, protocolDefs, protocolTypes)
        : "";
      const protocolSettings = server?.protocol_settings || {};
      const initialTags = (server?.tags || []).filter(Boolean);
      setTags(initialTags);
      setInputVal("");
      const machineId = server
        ? (server?.machine_id ?? null)
        : (initialMachineId ?? null);
      reset({
        id: server?.id,
        name: server?.name || "",
        type: serverType,
        host: server?.host || "",
        port:
          server?.port != null && String(server.port) !== ""
            ? String(server.port)
            : "",
        server_port:
          server?.server_port != null ? server.server_port : "",
        rate: server?.rate ?? 1,
        traffic_limit_gb: server?.traffic_limit
          ? Math.round((server.traffic_limit / 1024 / 1024 / 1024) * 100) / 100
          : 0,
        code: server?.code || "",
        group_ids: (server?.group_ids || []).map(Number),
        machine_id: machineId,
        parent_id: server?.parent_id ?? null,
        show: server ? !!server.show : true,
        banned: !!server?.banned,
        protocol_settings: protocolSettings,
        cert_config: server?.cert_config || { cert_mode: "none" },
        custom_outbounds: server?.custom_outbounds ?? null,
        custom_routes: server?.custom_routes ?? null,
        route_ids: (server?.route_ids || []).map(Number),
      });
    }
    // 不把 protocolDefs / protocolTypes 列入依赖：异步加载完成不应重新 reset 覆盖用户已编辑内容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, server, initialMachineId, reset]);

  // 协议定义异步到达后再把历史别名类型校正为规范类型（只改 type，不重置其他字段）
  useEffect(() => {
    if (!open || !server || protocolDefs.length === 0) return;
    const current = getValues("type");
    if (!current) return;
    const resolved = resolveProtocolType(current, protocolDefs, protocolTypes);
    if (resolved !== current) {
      setValue("type", resolved, { shouldValidate: true });
    }
  }, [open, server, protocolDefs, protocolTypes, getValues, setValue]);

  const onSubmit = async (values: FormValues) => {
    try {
      const payload: any = {
        ...values,
        traffic_limit: values.traffic_limit_gb
          ? gbToBytes(values.traffic_limit_gb)
          : 0,
        tags,
        show: values.show ? 1 : 0,
        banned: values.banned ? 1 : 0,
        cert_config: values.cert_config || { cert_mode: "none" },
        custom_outbounds: values.custom_outbounds?.length
          ? values.custom_outbounds
          : null,
        custom_routes: values.custom_routes?.length
          ? values.custom_routes
          : null,
        route_ids: values.route_ids || [],
      };
      delete payload.traffic_limit_gb;

      if (server) {
        await saveServer({ ...payload, id: server.id });
      } else {
        await saveServer(payload);
      }
      toast.success(t("server.form.success"));
      // 先关闭弹窗，再触发列表失效刷新：避免弹窗内未过滤的 getNodes 在过滤状态下被重新请求
      onOpenChange(false);
      onSaved();
      qc.invalidateQueries({ queryKey: ["server-form", "nodes"] });
    } catch (e: any) {
      toast.error(t("server.messages.saveFailed"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-2 shrink-0">
          <div className="flex items-center justify-between gap-4">
            <div>
              <DialogTitle>
                {server
                  ? t("server.form.edit_node")
                  : t("server.form.add_node")}
              </DialogTitle>
              <DialogDescription>
                {t("server.manage.description")}
                <span className="mt-1 block text-sm text-muted-foreground">
                  {t("server.form.required_fields_hint")}
                </span>
              </DialogDescription>
            </div>
            <div className="w-48 shrink-0 mr-10 space-y-1">
              <Controller
                control={control}
                name="type"
                rules={{ required: true }}
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger
                      className={cn(errors.type && "border-destructive")}
                    >
                      <SelectValue
                        placeholder={t("server.form.type.placeholder")}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {protocolTypes.map((p) => (
                        <SelectItem key={p.type} value={p.type}>
                          {p.name}
                        </SelectItem>
                      ))}
                      {/* 列表未返回当前节点类型（历史别名/插件停用/加载中）时保留可选项，避免触发器空白 */}
                      {selectedType &&
                        !protocolTypes.some((p) => p.type === selectedType) && (
                          <SelectItem value={selectedType}>
                            {currentDef?.name || selectedType}
                          </SelectItem>
                        )}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.type ? (
                <p className="text-sm text-destructive">
                  {t("server.form.type.select_error")}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  <span className="text-destructive">*</span>{" "}
                  {t("server.form.required_mark")}
                </p>
              )}
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={handleSubmit(onSubmit, () => {
            toast.error(t("server.form.required_fields_hint"));
          })}
          className="flex flex-col min-h-0 flex-1"
        >
          <div className="flex-1 min-h-0 overflow-y-auto space-y-6 px-6 py-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                className="sm:col-span-2"
                label={t("server.form.name.label")}
                required
                error={errors.name ? t("server.form.name.error") : undefined}
              >
                <Input
                  placeholder={t("server.form.name.placeholder")}
                  {...register("name", {
                    required: true,
                    validate: (v) => !!String(v || "").trim(),
                  })}
                />
              </FormField>

              <FormField
                label={t("server.form.code.label")}
                optionalText={t("server.form.code.optional")}
                hint={t("server.form.code.hint")}
              >
                <Input
                  placeholder={t("server.form.code.placeholder")}
                  {...register("code")}
                />
              </FormField>

              <FormField
                label={t("server.form.host.label")}
                required
                error={errors.host ? t("server.form.host.error") : undefined}
              >
                <Input
                  placeholder={t("server.form.host.placeholder")}
                  {...register("host", {
                    required: true,
                    validate: (v) => !!String(v || "").trim(),
                  })}
                />
              </FormField>

              <FormField
                label={t("server.form.rate.label")}
                required
                hint={t("server.form.rate.hint")}
                error={
                  errors.rate
                    ? errors.rate.type === "min"
                      ? t("server.form.rate.error_gte_zero")
                      : t("server.form.rate.error")
                    : undefined
                }
              >
                <Input
                  type="number"
                  step="0.01"
                  className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  {...register("rate", {
                    required: true,
                    valueAsNumber: true,
                    min: 0,
                    validate: (v) => Number.isFinite(v),
                  })}
                />
              </FormField>

              <FormField
                label={`${t("server.form.port.label")} / ${t("server.form.server_port.label")}`}
                required
                hint={t("server.form.port.tooltip")}
                error={
                  errors.port || errors.server_port
                    ? errors.port
                      ? t("server.form.port.error")
                      : t("server.form.server_port.error")
                    : undefined
                }
              >
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <Input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={t("server.form.port.placeholder")}
                      aria-label={t("server.form.port.label")}
                      className={cn(errors.port && "border-destructive")}
                      {...register("port", {
                        required: true,
                        setValueAs: (v) =>
                          typeof v === "string" ? v.trim() : v,
                        validate: (v) => {
                          const s = String(v ?? "").trim();
                          if (!s) return false;
                          // 单端口或范围
                          return /^\d+$/.test(s) || /^\d+\s*-\s*\d+$/.test(s);
                        },
                      })}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                    title={t("server.form.port.sync")}
                    onClick={() => {
                      const p = String(watch("port") ?? "").trim();
                      if (/^\d+$/.test(p)) {
                        setValue("server_port", Number(p), {
                          shouldValidate: true,
                        });
                      }
                    }}
                  >
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                  <div className="flex-1">
                    <Label className="sr-only">
                      {t("server.form.server_port.label")}
                    </Label>
                    <Input
                      type="number"
                      className={cn(
                        "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
                        errors.server_port && "border-destructive",
                      )}
                      placeholder={t("server.form.server_port.placeholder")}
                      title={t("server.form.server_port.tooltip")}
                      aria-label={t("server.form.server_port.label")}
                      {...register("server_port", {
                        required: true,
                        setValueAs: (v) => {
                          if (v === "" || v === null || v === undefined)
                            return "";
                          const n = Number(v);
                          return Number.isFinite(n) ? n : "";
                        },
                        validate: (v) => {
                          if (v === "" || v === null || v === undefined)
                            return false;
                          const n = Number(v);
                          return Number.isFinite(n) && n > 0;
                        },
                      })}
                    />
                  </div>
                </div>
              </FormField>

              <FormField
                label={`${t("server.form.traffic_limit.label")} (${t("server.form.traffic_limit_unit")})`}
                optionalText={t("server.form.optional_mark")}
                hint={t("server.form.traffic_limit.hint")}
              >
                <Input
                  type="number"
                  step="0.01"
                  className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  placeholder={t("server.form.traffic_limit.placeholder")}
                  {...register("traffic_limit_gb", { valueAsNumber: true })}
                />
              </FormField>

              <FormField
                className="sm:col-span-2"
                label={t("server.form.machine.label")}
                optionalText={t("server.form.optional_mark")}
                hint={t("server.form.machine.hint")}
              >
                <Controller
                  control={control}
                  name="machine_id"
                  render={({ field }) => (
                    <Popover open={machineSelectOpen} onOpenChange={setMachineSelectOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={machineSelectOpen}
                          className="w-full justify-between"
                        >
                          {field.value == null
                            ? t("server.form.machine.placeholder")
                            : (filteredMachines as any[]).find((m) => m.id === field.value)
                                ?.name ?? String(field.value)}
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0">
                        <Command shouldFilter={false}>
                          <CommandInput
                            placeholder={t("common.search")}
                            value={machineSearch}
                            onValueChange={setMachineSearch}
                          />
                          <CommandList>
                            <CommandGroup>
                              <CommandItem
                                value={SELECT_NONE}
                                onSelect={() => {
                                  field.onChange(null);
                                  setMachineSelectOpen(false);
                                }}
                              >
                                {t("server.form.machine.none")}
                              </CommandItem>
                              {(filteredMachines as any[]).length === 0 ? (
                                <div className="py-6 text-center text-sm text-muted-foreground">
                                  {machineSearch
                                    ? t("common.noMatch")
                                    : t("common.loading")}
                                </div>
                              ) : (
                                (filteredMachines as any[]).map((m) => (
                                  <CommandItem
                                    key={m.id}
                                    value={String(m.id)}
                                    onSelect={() => {
                                      field.onChange(m.id);
                                      setMachineSelectOpen(false);
                                    }}
                                  >
                                    <span className="flex items-center gap-2">
                                      <span
                                        className={cn(
                                          "size-2 rounded-full shrink-0",
                                          m.is_active
                                            ? "bg-emerald-500"
                                            : "bg-muted-foreground",
                                        )}
                                      />
                                      {m.name}
                                    </span>
                                  </CommandItem>
                                ))
                              )}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  )}
                />
              </FormField>

              <FormField
                className="sm:col-span-2"
                label={t("server.form.parent.label")}
                optionalText={t("server.form.optional_mark")}
                hint={t("server.form.parent.hint")}
              >
                <Controller
                  control={control}
                  name="parent_id"
                  render={({ field }) => (
                    <Select
                      value={field.value == null ? SELECT_NONE : String(field.value)}
                      onValueChange={(v) =>
                        field.onChange(v === SELECT_NONE ? null : Number(v))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue
                          placeholder={t("server.form.parent.placeholder")}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={SELECT_NONE}>
                          {t("server.form.parent.none")}
                        </SelectItem>
                        {allNodes
                          .filter(
                            (n: any) =>
                              n.id !== server?.id &&
                              n.type === watch("type") &&
                              !n.parent_id,
                          )
                          .map((n: any) => (
                            <SelectItem key={n.id} value={String(n.id)}>
                              {n.name} (#{n.id})
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>

              {server?.id ? (
                <VirtualNodeList
                  parentId={server.id}
                  parentGroupIds={(watch("group_ids") || []).map(Number)}
                  enabled={open}
                />
              ) : null}

              <FormField
                className="sm:col-span-2"
                label={t("server.form.tags.label")}
                optionalText={t("server.form.tags.optional")}
                hint={t("server.form.tags.hint")}
              >
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-within:ring-1 focus-within:ring-ring">
                  {tags.map((tag, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-sm font-medium"
                    >
                      {tag}
                      <button
                        type="button"
                        className="hover:text-destructive"
                        onClick={() => setTags(tags.filter((_, j) => j !== i))}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  <input
                    className="min-w-[80px] flex-1 border-0 bg-transparent p-0 text-sm outline-none placeholder:text-muted-foreground"
                    placeholder={t("server.form.tags.placeholder")}
                    value={inputVal}
                    onChange={(e) => setInputVal(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === ",") {
                        e.preventDefault();
                        addTag();
                      }
                      if (e.key === "Backspace" && !inputVal && tags.length) {
                        setTags(tags.slice(0, -1));
                      }
                    }}
                    onBlur={() => addTag()}
                  />
                </div>
              </FormField>

              <FormField
                className="sm:col-span-2"
                label={t("server.form.groups.label")}
                optionalText={t("server.form.optional_mark")}
                hint={t("server.form.groups.hint")}
              >
                <Controller
                  control={control}
                  name="group_ids"
                  render={({ field }) => (
                    <div className="flex flex-wrap gap-2 rounded-md border p-2">
                      {groups.length === 0 && (
                        <span className="text-sm text-muted-foreground">
                          {t("server.form.groups.empty")}
                        </span>
                      )}
                      {groups.map((g) => {
                        const active = field.value.includes(g.id);
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() =>
                              field.onChange(
                                active
                                  ? field.value.filter((x) => x !== g.id)
                                  : [...field.value, g.id],
                              )
                            }
                            className={
                              "rounded-md border px-3 py-1 text-sm transition-colors " +
                              (active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "hover:bg-accent")
                            }
                          >
                            {g.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                />
              </FormField>

              <FormField
                className="sm:col-span-2"
                label={t("server.form.routes.label")}
                optionalText={t("server.form.optional_mark")}
                hint={t("server.form.routes.hint")}
              >
                <Controller
                  control={control}
                  name="route_ids"
                  render={({ field }) => (
                    <div className="flex flex-wrap gap-2 rounded-md border p-2">
                      {routes.length === 0 && (
                        <span className="text-sm text-muted-foreground">
                          {t("server.form.routes.empty")}
                        </span>
                      )}
                      {routes.map((r) => {
                        const active = (field.value || []).includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() =>
                              field.onChange(
                                active
                                  ? (field.value || []).filter((x) => x !== r.id)
                                  : [...(field.value || []), r.id],
                              )
                            }
                            className={
                              "rounded-md border px-3 py-1 text-sm transition-colors " +
                              (active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "hover:bg-accent")
                            }
                          >
                            {r.remarks}
                            <span className="ml-1 opacity-70">#{r.id}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                />
              </FormField>
            </div>

            {selectedType && (
              <div className="space-y-3 rounded-md border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-medium">
                    {t("server.form.protocolSection")}
                  </h4>
                  <span className="text-sm text-muted-foreground">
                    <span className="text-destructive">*</span>{" "}
                    {t("server.form.required_mark")}
                  </span>
                </div>
                {currentDef ? (
                  <ProtocolConfigFields
                    fields={currentDef?.config_fields || {}}
                    prefix=""
                    register={register}
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    errors={errors}
                    validationRules={currentDef?.validation_rules || {}}
                  />
                ) : open && protocolDefsPending ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("common.loading")}
                  </p>
                ) : protocolDefsError ? (
                  <div className="flex items-center gap-2">
                    <p className="text-sm text-destructive">
                      {t("common.http.requestFailed")}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => refetchProtocolDefs()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t("common.refresh")}
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("server.form.type.configHint")}
                  </p>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 border-t px-6 py-4 shrink-0">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setAdvancedOpen(true)}
            >
              <Settings2 className="h-4 w-4" />
              {t("server.dynamic_form.advanced.trigger_label")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {t("server.form.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("server.form.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>

      <AdvancedSettingsDialog
        open={advancedOpen}
        onOpenChange={setAdvancedOpen}
        watch={watch}
        setValue={setValue}
      />
    </Dialog>
  );
}

function ProtocolConfigFields({
  fields,
  prefix,
  register,
  control,
  watch,
  setValue,
  errors,
  validationRules,
}: {
  fields: Record<string, ProtocolConfigField>;
  prefix: string;
  register: any;
  control: any;
  watch: any;
  setValue: any;
  errors?: any;
  validationRules?: Record<string, string | string[]>;
}) {
  const { t } = useTranslation();
  const [networkSettingsOpen, setNetworkSettingsOpen] = useState(false);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const hasNetworkSettingsField =
    !prefix && Object.prototype.hasOwnProperty.call(fields, "network_settings");
  const rules = validationRules || {};

  const ruleFor = (fieldPath: string) => rules[fieldPath];
  const requiredFor = (fieldPath: string) =>
    isUnconditionallyRequired(ruleFor(fieldPath));
  const errorFor = (fieldPath: string): string | undefined => {
    // errors.protocol_settings.a.b
    const parts = ("protocol_settings." + fieldPath).split(".");
    let cur: any = errors;
    for (const p of parts) {
      if (!cur) return undefined;
      cur = cur[p];
    }
    return cur ? t("server.form.required_mark") : undefined;
  };

  const pluginHints: Record<string, string> = {
    "simple-obfs": t("server.dynamic_form.shadowsocks.plugin.obfs_hint"),
    "v2ray-plugin": t("server.dynamic_form.shadowsocks.plugin.v2ray_hint"),
    "gost-plugin": t("server.dynamic_form.shadowsocks.plugin.gost_hint"),
    "shadow-tls": t("server.dynamic_form.shadowsocks.plugin.shadow_tls_hint"),
    restls: t("server.dynamic_form.shadowsocks.plugin.restls_hint"),
    kcptun: t("server.dynamic_form.shadowsocks.plugin.kcptun_hint"),
  };

  return (
    <div className="space-y-3">
      {Object.entries(fields).map(([key, field]) => {
        // network_settings 改由「传输协议」旁的文字按钮弹窗编辑
        if (key === "network_settings" && !prefix) {
          return null;
        }

        const fieldPath = prefix ? `${prefix}.${key}` : key;
        const fieldName = field.label || key;
        let desc = field.description;

        if (key === "plugin_opts" && !prefix) {
          const selectedPlugin = watch("protocol_settings.plugin");
          desc =
            selectedPlugin && pluginHints[selectedPlugin]
              ? pluginHints[selectedPlugin]
              : "";
        }

        if (field.show_when) {
          const shouldShow = Object.entries(field.show_when).every(
            ([dep, val]) => {
              const depPath = `protocol_settings.${prefix ? `${prefix}.${dep}` : dep}`;
              return String(watch(depPath)) === String(val);
            },
          );
          if (!shouldShow) return null;
        }

        if (
          key === "plugin_opts" &&
          !prefix &&
          !watch("protocol_settings.plugin")
        ) {
          return null;
        }

        if (field.type === "object" && field.fields) {
          return (
            <div key={key} className="space-y-2 rounded-md border p-3">
              <Label className="text-sm font-medium">{fieldName}</Label>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <ProtocolConfigFields
                fields={field.fields}
                prefix={fieldPath}
                register={register}
                control={control}
                watch={watch}
                setValue={setValue}
                errors={errors}
                validationRules={validationRules}
              />
            </div>
          );
        }

        if (field.type === "boolean") {
          return (
            <div
              key={key}
              className="flex items-center justify-between rounded-md border p-3"
            >
              <div>
                <Label className="text-sm font-normal">{fieldName}</Label>
                {desc && (
                  <p className="text-sm text-muted-foreground">{desc}</p>
                )}
              </div>
              <Controller
                control={control}
                name={`protocol_settings.${fieldPath}`}
                render={({ field: controllerField }) => (
                  <Switch
                    checked={!!controllerField.value}
                    onCheckedChange={controllerField.onChange}
                  />
                )}
              />
            </div>
          );
        }

        if (field.options) {
          // uTLS 元选项 random / randomized 使用 i18n 文案，其它指纹沿用后端 label
          // Radix SelectItem 禁止 value=""，后端 '' => '无/None' 映射为 SELECT_NONE
          const hasEmptyOption = Object.prototype.hasOwnProperty.call(
            field.options,
            "",
          );
          const entries = Object.entries(field.options).map(
            ([value, label]): [string, string] => {
              const selectValue = value === "" ? SELECT_NONE : value;
              if (key === "fingerprint" && (value === "random" || value === "randomized")) {
                const i18nKey = `server.dynamic_form.utls.fingerprint.${value}`;
                const translated = t(i18nKey);
                return [selectValue, translated !== i18nKey ? translated : label];
              }
              return [selectValue, label];
            },
          );
          const optionSelectValues = new Set(entries.map(([v]) => v));
          const isNumericOptionField =
            field.type === "integer" || field.type === "number";
          const isMulti = field.type === "array";

          const toSelectValue = (raw: unknown): string | undefined => {
            if (raw === undefined || raw === null || raw === "") {
              return hasEmptyOption ? SELECT_NONE : undefined;
            }
            const s = String(raw);
            // 已有匹配项（含 TLS 的 "0"/"1"）
            if (optionSelectValues.has(s)) return s;
            // 无匹配时不强制 value，避免触发器空白（显示 placeholder）
            return undefined;
          };

          const fromSelectValue = (v: string) => {
            if (v === SELECT_NONE) {
              // 有空 option 时写回 ""（插件/流控等）；否则写 null
              return hasEmptyOption ? "" : null;
            }
            if (isNumericOptionField) {
              const n = Number(v);
              return Number.isNaN(n) ? v : n;
            }
            return v;
          };

          if (isMulti) {
            return (
              <div key={key} className="space-y-2">
                <Label>
                  {fieldName}
                  {requiredFor(fieldPath) ? (
                    <span className="ml-1 text-destructive">*</span>
                  ) : null}
                </Label>
                {desc && (
                  <p className="text-sm text-muted-foreground">{desc}</p>
                )}
                <Controller
                  control={control}
                  name={`protocol_settings.${fieldPath}`}
                  rules={
                    requiredFor(fieldPath)
                      ? {
                          validate: (v) =>
                            Array.isArray(v) ? v.length > 0 : !!v,
                        }
                      : undefined
                  }
                  render={({ field: controllerField }) => {
                    const selected = Array.isArray(controllerField.value)
                      ? controllerField.value
                      : [];
                    return (
                      <MultiSelect
                        options={entries}
                        selected={selected}
                        onChange={(vals) => controllerField.onChange(vals)}
                        placeholder={field.placeholder || t("common.selectField", { name: fieldName })}
                      />
                    );
                  }}
                />
                {errorFor(fieldPath) ? (
                  <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
                ) : null}
              </div>
            );
          }

          // 传输协议：旁挂「网络设置」文字按钮，弹窗编辑 network_settings
          const showNetworkSettingsBtn =
            key === "network" && !prefix && hasNetworkSettingsField;

          return (
            <div key={key} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>
                  {fieldName}
                  {requiredFor(fieldPath) ? (
                    <span className="ml-1 text-destructive">*</span>
                  ) : null}
                </Label>
                {showNetworkSettingsBtn && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-sm"
                    onClick={() => setNetworkSettingsOpen(true)}
                  >
                    {t("server.network_settings.edit_protocol_config")}
                  </Button>
                )}
              </div>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <Controller
                control={control}
                name={`protocol_settings.${fieldPath}`}
                rules={
                  requiredFor(fieldPath)
                    ? {
                        validate: (v) =>
                          v !== undefined && v !== null && String(v) !== "",
                      }
                    : undefined
                }
                render={({ field: controllerField }) => {
                  const selectValue = toSelectValue(controllerField.value);
                  return (
                    <Select
                      value={selectValue}
                      onValueChange={(v) =>
                        controllerField.onChange(fromSelectValue(v))
                      }
                    >
                      <SelectTrigger
                        className={cn(
                          errorFor(fieldPath) && "border-destructive",
                        )}
                      >
                        <SelectValue
                          placeholder={field.placeholder || t("common.selectField", { name: fieldName })}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {entries.map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  );
                }}
              />
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        if (field.type === "integer" || field.type === "number") {
          return (
            <div key={key} className="space-y-2">
              <Label>
                {fieldName}
                {requiredFor(fieldPath) ? (
                  <span className="ml-1 text-destructive">*</span>
                ) : null}
              </Label>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <Input
                type="number"
                placeholder={field.placeholder || t("common.inputField", { name: fieldName })}
                {...register(`protocol_settings.${fieldPath}`, {
                  valueAsNumber: true,
                  ...(requiredFor(fieldPath)
                    ? {
                        required: true,
                        validate: (v: any) =>
                          v !== "" && v !== null && v !== undefined && !Number.isNaN(v),
                      }
                    : {}),
                })}
              />
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        if (field.type === "array" || field.type === "object") {
          return (
            <div key={key} className="space-y-2">
              <Label>{fieldName}</Label>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <Controller
                control={control}
                name={`protocol_settings.${fieldPath}`}
                render={({ field: controllerField }) => (
                  <textarea
                    className="flex w-full min-h-[60px] rounded-md border border-input bg-transparent px-3 py-2 text-sm font-mono"
                    value={
                      controllerField.value
                        ? JSON.stringify(controllerField.value, null, 2)
                        : ""
                    }
                    onChange={(e) => {
                      try {
                        controllerField.onChange(JSON.parse(e.target.value));
                      } catch {
                        controllerField.onChange(e.target.value);
                      }
                    }}
                  />
                )}
              />
            </div>
          );
        }

        if (key === "public_key" && prefix === "reality_settings") {
          return (
            <div key={key} className="space-y-2">
              <Label>
                {fieldName}
                {requiredFor(fieldPath) ? (
                  <span className="ml-1 text-destructive">*</span>
                ) : null}
              </Label>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <div className="relative">
                <Input
                  placeholder={field.placeholder || t("common.inputField", { name: fieldName })}
                  className="pr-10"
                  {...register(`protocol_settings.${fieldPath}`, {
                    ...(requiredFor(fieldPath)
                      ? {
                          required: true,
                          validate: (v: any) =>
                            !!String(v ?? "").trim(),
                        }
                      : {}),
                  })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full w-9 text-muted-foreground hover:text-foreground"
                  title={t("server.form.virtualNode.generateKeyPair")}
                  disabled={generatingKey === "reality"}
                  onClick={async () => {
                    setGeneratingKey("reality");
                    try {
                      const { generateRealityKey } =
                        await import("@/api/server");
                      const res = await generateRealityKey();
                      setValue(
                        `protocol_settings.reality_settings.public_key`,
                        res.public_key,
                        { shouldValidate: true, shouldDirty: true },
                      );
                      setValue(
                        `protocol_settings.reality_settings.private_key`,
                        res.private_key,
                        { shouldValidate: true, shouldDirty: true },
                      );
                      if (res.short_id) {
                        setValue(
                          `protocol_settings.reality_settings.short_id`,
                          res.short_id,
                          { shouldValidate: true, shouldDirty: true },
                        );
                      }
                    } catch {
                      /* ignore */
                    } finally {
                      setGeneratingKey(null);
                    }
                  }}
                >
                  {generatingKey === "mieru" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </Button>
              </div>
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        // ECH 配置：多行 PEM + 输入框右上角刷新按钮，一键填 key/config 并启用 ECH
        if (
          key === "config" &&
          (prefix === "ech" || prefix.endsWith(".ech"))
        ) {
          return (
            <div key={key} className="space-y-2">
              <Label>
                {fieldName}
                {requiredFor(fieldPath) ? (
                  <span className="ml-1 text-destructive">*</span>
                ) : null}
              </Label>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <div className="relative">
                <Controller
                  control={control}
                  name={`protocol_settings.${fieldPath}`}
                  rules={
                    requiredFor(fieldPath)
                      ? {
                          validate: (v) =>
                            v !== undefined &&
                            v !== null &&
                            String(v).trim() !== "",
                        }
                      : undefined
                  }
                  render={({ field: controllerField }) => (
                    <textarea
                      className={cn(
                        "flex w-full min-h-[140px] rounded-md border border-input bg-transparent px-3 py-2 pr-10 text-sm font-mono",
                        errorFor(fieldPath) && "border-destructive",
                      )}
                      placeholder={
                        field.placeholder ||
                        t("common.inputField", { name: fieldName })
                      }
                      value={controllerField.value ?? ""}
                      onChange={(e) => controllerField.onChange(e.target.value)}
                      onBlur={controllerField.onBlur}
                      ref={controllerField.ref}
                    />
                  )}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1 h-8 w-8 text-muted-foreground hover:text-foreground"
                  title={
                    t("server.dynamic_form.ech.generate") ||
                    t("server.form.virtualNode.generateKeyPair")
                  }
                  onClick={async () => {
                    setGeneratingKey("ech");
                    try {
                      const { generateEchKey } = await import("@/api/server");
                      // 优先用 query_server_name / 同级 server_name 作 public_name
                      const qsn = watch(
                        `protocol_settings.${prefix}.query_server_name`,
                      ) as string | undefined;
                      const parentPrefix = prefix.includes(".")
                        ? prefix.slice(0, prefix.lastIndexOf("."))
                        : "";
                      const sni =
                        (watch(
                          `protocol_settings.${parentPrefix ? `${parentPrefix}.` : ""}server_name`,
                        ) as string | undefined) ||
                        (watch(
                          "protocol_settings.tls_settings.server_name",
                        ) as string | undefined) ||
                        (watch("protocol_settings.tls.server_name") as
                          | string
                          | undefined);
                      const publicName =
                        (qsn && String(qsn).trim()) ||
                        (sni && String(sni).trim()) ||
                        "ech.example.com";
                      const res = await generateEchKey(publicName);
                      setValue(`protocol_settings.${prefix}.key`, res.key, {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                      setValue(
                        `protocol_settings.${prefix}.config`,
                        res.config,
                        { shouldDirty: true, shouldValidate: true },
                      );
                      setValue(`protocol_settings.${prefix}.enabled`, true, {
                        shouldDirty: true,
                      });
                    } catch {
                      /* ignore */
                    } finally {
                      setGeneratingKey(null);
                    }
                  }}
                >
                  {generatingKey === "mieru" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </Button>
              </div>
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        // Mieru 流量特征伪装：与 Reality 公钥同款 — 输入框内嵌刷新按钮生成 Base64
        if (key === "traffic_pattern" && !prefix) {
          return (
            <div key={key} className="space-y-2">
              <Label>
                {fieldName}
                {requiredFor(fieldPath) ? (
                  <span className="ml-1 text-destructive">*</span>
                ) : null}
              </Label>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <div className="relative">
                <Input
                  placeholder={
                    field.placeholder ||
                    t("common.inputField", { name: fieldName })
                  }
                  className="pr-10 font-mono text-sm"
                  {...register(`protocol_settings.${fieldPath}`, {
                    ...(requiredFor(fieldPath)
                      ? {
                          required: true,
                          validate: (v: any) => !!String(v ?? "").trim(),
                        }
                      : {}),
                  })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full w-9 text-muted-foreground hover:text-foreground"
                  title={t("server.dynamic_form.mieru.traffic_pattern.generate")}
                  onClick={async () => {
                    setGeneratingKey("mieru");
                    try {
                      const { generateMieruTrafficPattern } =
                        await import("@/api/server");
                      const res = await generateMieruTrafficPattern();
                      setValue(
                        "protocol_settings.traffic_pattern",
                        res.traffic_pattern,
                        { shouldValidate: true, shouldDirty: true },
                      );
                    } catch {
                      /* ignore */
                    } finally {
                      setGeneratingKey(null);
                    }
                  }}
                >
                  {generatingKey === "mieru" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </Button>
              </div>
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        // TrustTunnel ClientRandom Auth Key：输入框内嵌刷新按钮，一键生成 16 字节随机 hex（纯前端生成）
        if (key === "client_random_auth_key" && !prefix) {
          return (
            <div key={key} className="space-y-2">
              <Label>
                {fieldName}
                {requiredFor(fieldPath) ? (
                  <span className="ml-1 text-destructive">*</span>
                ) : null}
              </Label>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <div className="relative">
                <Input
                  placeholder={
                    field.placeholder ||
                    t("common.inputField", { name: fieldName })
                  }
                  className="pr-10 font-mono text-sm"
                  {...register(`protocol_settings.${fieldPath}`, {
                    ...(requiredFor(fieldPath)
                      ? {
                          required: true,
                          validate: (v: any) => !!String(v ?? "").trim(),
                        }
                      : {}),
                  })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full w-9 text-muted-foreground hover:text-foreground"
                  title={t("server.dynamic_form.trusttunnel.client_random_auth_key.generate")}
                  onClick={() => {
                    const bytes = new Uint8Array(16);
                    crypto.getRandomValues(bytes);
                    const hex = Array.from(bytes, (b) =>
                      b.toString(16).padStart(2, "0"),
                    ).join("");
                    setValue(`protocol_settings.${fieldPath}`, hex, {
                      shouldValidate: true,
                      shouldDirty: true,
                    });
                  }}
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        // Sudoku master public key：与 Reality 公钥同款 — 输入框内嵌刷新按钮，一键填公私钥
        if (key === "master_public_key" && !prefix) {
          return (
            <div key={key} className="space-y-2">
              <Label>
                {fieldName}
                {requiredFor(fieldPath) ? (
                  <span className="ml-1 text-destructive">*</span>
                ) : null}
              </Label>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <div className="relative">
                <Input
                  placeholder={
                    field.placeholder ||
                    t("common.inputField", { name: fieldName })
                  }
                  className="pr-10"
                  {...register(`protocol_settings.${fieldPath}`, {
                    ...(requiredFor(fieldPath)
                      ? {
                          required: true,
                          validate: (v: any) => !!String(v ?? "").trim(),
                        }
                      : {}),
                  })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full w-9 text-muted-foreground hover:text-foreground"
                  title={t("server.form.virtualNode.generateKeyPair")}
                  onClick={async () => {
                    setGeneratingKey("sudoku");
                    try {
                      const { generateSudokuKey } =
                        await import("@/api/server");
                      const res = await generateSudokuKey();
                      setValue(
                        "protocol_settings.master_public_key",
                        res.master_public_key,
                        { shouldValidate: true, shouldDirty: true },
                      );
                      setValue(
                        "protocol_settings.master_private_key",
                        res.master_private_key,
                        { shouldValidate: true, shouldDirty: true },
                      );
                    } catch {
                      /* ignore */
                    } finally {
                      setGeneratingKey(null);
                    }
                  }}
                >
                  {generatingKey === "mieru" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </Button>
              </div>
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        // VLESS Encryption：一键生成 ML-KEM-768 后量子密钥对（decryption + encryption）
        if (prefix === "encryption" && (key === "decryption" || key === "encryption")) {
          const isServer = key === "decryption";
          const ns = "server.dynamic_form.vless.encryption";
          const side = isServer ? "server" : "client";
          return (
            <div key={key} className="space-y-2">
              <Label>
                {t(`${ns}.${side}_label`)}
                {requiredFor(fieldPath) ? (
                  <span className="ml-1 text-destructive">*</span>
                ) : null}
              </Label>
              <p className="text-sm text-muted-foreground">
                {t(`${ns}.${side}_description`)}
              </p>
              <div className="relative">
                <Input
                  placeholder={t(`${ns}.${side}_placeholder`)}
                  className="pr-10 font-mono text-sm"
                  {...register(`protocol_settings.${fieldPath}`, {
                    ...(requiredFor(fieldPath)
                      ? {
                          required: true,
                          validate: (v: any) => !!String(v ?? "").trim(),
                        }
                      : {}),
                  })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0 top-0 h-full w-9 text-muted-foreground hover:text-foreground"
                  title={t(`${ns}.generate`)}
                  disabled={generatingKey === "vless-encryption"}
                  onClick={async () => {
                    setGeneratingKey("vless-encryption");
                    try {
                      const { generateVlessEncryptionKey } =
                        await import("@/api/server");
                      const res = await generateVlessEncryptionKey();
                      setValue(
                        "protocol_settings.encryption.decryption",
                        res.decryption,
                        { shouldValidate: true, shouldDirty: true },
                      );
                      setValue(
                        "protocol_settings.encryption.encryption",
                        res.encryption,
                        { shouldValidate: true, shouldDirty: true },
                      );
                      setValue("protocol_settings.encryption.enabled", true, {
                        shouldDirty: true,
                      });
                      toast.success(t(`${ns}.generate_success`));
                    } catch {
                      /* ignore */
                    } finally {
                      setGeneratingKey(null);
                    }
                  }}
                >
                  {generatingKey === "vless-encryption" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                </Button>
              </div>
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        // 多行 string（anytls padding_scheme / ECH PEM 等）用 textarea
        const isEchPemField =
          (key === "config" || key === "key") &&
          (prefix === "ech" || prefix.endsWith(".ech"));
        const isMultilineString =
          field.type === "string" &&
          (key === "padding_scheme" ||
            isEchPemField ||
            (typeof field.default === "string" && field.default.includes("\n")));

        if (isMultilineString) {
          const isPaddingScheme = key === "padding_scheme";
          return (
            <div key={key} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>
                  {fieldName}
                  {requiredFor(fieldPath) ? (
                    <span className="ml-1 text-destructive">*</span>
                  ) : null}
                </Label>
                {isPaddingScheme && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 shrink-0 px-2 text-sm"
                    disabled={generatingKey === "anytls-padding"}
                    onClick={async () => {
                      setGeneratingKey("anytls-padding");
                      try {
                        const { generateAnyTLSPaddingScheme } =
                          await import("@/api/server");
                        const res = await generateAnyTLSPaddingScheme();
                        setValue(
                          `protocol_settings.${fieldPath}`,
                          res.padding_scheme,
                          { shouldValidate: true, shouldDirty: true },
                        );
                      } catch {
                        /* ignore */
                      } finally {
                        setGeneratingKey(null);
                      }
                    }}
                  >
                    {generatingKey === "anytls-padding" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    {t("server.dynamic_form.anytls.padding_scheme.generate")}
                  </Button>
                )}
              </div>
              {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
              <Controller
                control={control}
                name={`protocol_settings.${fieldPath}`}
                rules={
                  requiredFor(fieldPath)
                    ? {
                        validate: (v) =>
                          v !== undefined &&
                          v !== null &&
                          String(v).trim() !== "",
                      }
                    : undefined
                }
                render={({ field: controllerField }) => (
                  <textarea
                    className={cn(
                      "flex w-full min-h-[140px] rounded-md border border-input bg-transparent px-3 py-2 text-sm font-mono",
                      errorFor(fieldPath) && "border-destructive",
                    )}
                    placeholder={
                      field.placeholder ||
                      t("common.inputField", { name: fieldName })
                    }
                    value={
                      Array.isArray(controllerField.value)
                        ? controllerField.value
                            .map((v: unknown) => String(v ?? ""))
                            .join("\n")
                        : (controllerField.value ?? "")
                    }
                    onChange={(e) => controllerField.onChange(e.target.value)}
                    onBlur={controllerField.onBlur}
                    ref={controllerField.ref}
                  />
                )}
              />
              {errorFor(fieldPath) ? (
                <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
              ) : null}
            </div>
          );
        }

        return (
          <div key={key} className="space-y-2">
            <Label>
              {fieldName}
              {requiredFor(fieldPath) ? (
                <span className="ml-1 text-destructive">*</span>
              ) : null}
            </Label>
            {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
            <Input
              placeholder={field.placeholder || t("common.inputField", { name: fieldName })}
              {...register(`protocol_settings.${fieldPath}`, {
                ...(requiredFor(fieldPath)
                  ? {
                      required: true,
                      validate: (v: any) =>
                        v !== undefined && v !== null && String(v).trim() !== "",
                    }
                  : {}),
              })}
            />
            {errorFor(fieldPath) ? (
              <p className="text-sm text-destructive">{errorFor(fieldPath)}</p>
            ) : null}
          </div>
        );
      })}

      {hasNetworkSettingsField && (
        <NetworkSettingsDialog
          open={networkSettingsOpen}
          onOpenChange={setNetworkSettingsOpen}
          network={watch("protocol_settings.network")}
          value={watch("protocol_settings.network_settings")}
          onConfirm={(next) =>
            setValue("protocol_settings.network_settings", next, {
              shouldDirty: true,
            })
          }
        />
      )}
    </div>
  );
}

function MultiSelect({
  options,
  selected,
  onChange,
  placeholder,
}: {
  options: [string, string][];
  selected: string[];
  onChange: (vals: string[]) => void;
  placeholder: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const toggle = useCallback(
    (value: string) => {
      onChange(
        selected.includes(value)
          ? selected.filter((v) => v !== value)
          : [...selected, value],
      );
    },
    [selected, onChange],
  );

  const remove = useCallback(
    (value: string) => {
      onChange(selected.filter((v) => v !== value));
    },
    [selected, onChange],
  );

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="h-auto min-h-10 w-full justify-between"
          >
            <div className="flex flex-wrap gap-1">
              {selected.length === 0 && (
                <span className="text-muted-foreground">{placeholder}</span>
              )}
              {selected.map((v) => {
                const label = options.find(([k]) => k === v)?.[1] || v;
                return (
                  <Badge
                    key={v}
                    variant="secondary"
                    className="gap-1 pr-1"
                    onClick={(e) => {
                      e.stopPropagation();
                      remove(v);
                    }}
                  >
                    {label}
                    <X className="h-3 w-3" />
                  </Badge>
                );
              })}
            </div>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0">
          <Command>
            <CommandInput placeholder={t("common.search")} />
            <CommandList>
              <CommandEmpty>{t("common.noMatch")}</CommandEmpty>
              <CommandGroup>
                {options.map(([value, label]) => {
                  const isSelected = selected.includes(value);
                  return (
                    <CommandItem
                      key={value}
                      value={value}
                      onSelect={() => toggle(value)}
                    >
                      <div
                        className={cn(
                          "mr-2 flex h-4 w-4 items-center justify-center rounded-md border border-primary",
                          isSelected
                            ? "bg-primary text-primary-foreground"
                            : "opacity-50",
                        )}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </div>
                      {label}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
