import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useUrlState, listQuerySchema } from "@/hooks/use-url-state";
import { useAsyncAction } from "@/hooks/use-async-action";;
import {
  Search,
  Plus,
  X,
  CheckCircle2,
  XCircle,
  Loader2,
  MoreHorizontal,
  Send,
  Ban,
  ShoppingCart,
  Copy,
  Eye,
  FilterX,
  CheckCheck,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/common/page-header";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { EmptyState } from "@/components/common/empty-state";
import { Pagination } from "@/components/common/pagination";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  fetchOrders,
  getOrderDetail,
  cancelOrder,
  markAsPaid,
  updateOrder,
  assignOrder,
  bulkConfirmCommission,
  type OrderItem,
} from "@/api/order";
import { usePlanOptions } from "@/hooks/use-plans";
import { cn, copyToClipboard, formatCurrency, formatDate } from "@/lib/utils";
import { adminPath } from "@/lib/paths";

const COL_COUNT = 9;

const statusVariant: Record<
  number,
  "default" | "destructive" | "success" | "warning" | "secondary"
> = {
  0: "warning",
  1: "default",
  2: "destructive",
  3: "success",
  4: "secondary",
};

const statusDot: Record<number, string> = {
  0: "bg-amber-500",
  1: "bg-primary",
  2: "bg-destructive",
  3: "bg-emerald-500",
  4: "bg-muted-foreground",
};

const statusKey: Record<number, string> = {
  0: "PENDING",
  1: "PROCESSING",
  2: "CANCELLED",
  3: "COMPLETED",
  4: "DISCOUNTED",
};

const typeKey: Record<number, string> = {
  1: "NEW",
  2: "RENEWAL",
  3: "UPGRADE",
  4: "RESET_FLOW",
  5: "DEPOSIT",
};

/** 类型徽章样式：弱色区分，不抢状态列视觉 */
const typeTone: Record<number, string> = {
  1: "border-border/60 bg-muted/40 text-foreground",
  2: "border-border/60 bg-muted/40 text-foreground",
  3: "border-border/60 bg-muted/40 text-foreground",
  4: "border-border/60 bg-muted/40 text-foreground",
  5: "border-border/60 bg-muted/40 text-foreground",
};

const commissionKey: Record<number, string> = {
  0: "PENDING",
  1: "PROCESSING",
  2: "VALID",
  3: "INVALID",
};

const commissionVariant: Record<
  number,
  "default" | "destructive" | "success" | "warning" | "secondary"
> = {
  0: "warning",
  1: "default",
  2: "success",
  3: "destructive",
};

/** 筛选用 period value → 展示用长 label key */
const PERIOD_FILTERS: Array<{ value: string; labelKey: string }> = [
  { value: "hourly", labelKey: "order.period.hour_price" },
  { value: "daily", labelKey: "order.period.day_price" },
  { value: "monthly", labelKey: "order.period.month_price" },
  { value: "quarterly", labelKey: "order.period.quarter_price" },
  { value: "half_yearly", labelKey: "order.period.half_year_price" },
  { value: "yearly", labelKey: "order.period.year_price" },
  { value: "two_yearly", labelKey: "order.period.two_year_price" },
  { value: "three_yearly", labelKey: "order.period.three_year_price" },
  { value: "onetime", labelKey: "order.period.onetime_price" },
  { value: "reset_traffic", labelKey: "order.period.reset_price" },
  { value: "deposit", labelKey: "order.period.deposit" },
];

const ASSIGN_PERIODS = [
  "hour_price",
  "day_price",
  "month_price",
  "quarter_price",
  "half_year_price",
  "year_price",
  "two_year_price",
  "three_year_price",
  "onetime_price",
  "reset_price",
] as const;

const TYPE_FILTERS = [
  { value: "1", type: 1 },
  { value: "2", type: 2 },
  { value: "3", type: 3 },
  { value: "4", type: 4 },
  { value: "5", type: 5 },
] as const;

const STATUS_FILTERS = [
  { value: "0", status: 0 },
  { value: "1", status: 1 },
  { value: "2", status: 2 },
  { value: "3", status: 3 },
  { value: "4", status: 4 },
] as const;

const COMMISSION_FILTERS = [
  { value: "0", status: 0 },
  { value: "1", status: 1 },
  { value: "2", status: 2 },
  { value: "3", status: 3 },
] as const;

function orderEmail(o: OrderItem): string | null {
  return o.user?.email || o.user_email || null;
}

/** 元输入 → 整数分；空/负数/小数超过2位返回 null，避免浮点乘法误差。 */
function yuanToCents(v: string): number | null {
  const m = v.trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 100 + (m[2] ? Number(m[2].padEnd(2, "0")) : 0);
}

export function OrderListPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [qs, setQs, query] = useUrlState(
    listQuerySchema({
      trade_no: { type: "string", default: "", debounce: 400 },
      type: { type: "string", default: "" },
      period: { type: "string", default: "" },
      status: { type: "string", default: "" },
      commission_status: { type: "string", default: "" },
      user_id: { type: "string", default: "" },
    }),
  );
  const { data: plans = [] } = usePlanOptions();
  const [detail, setDetail] = useState<OrderItem | null>(null);
  const [paidOrder, setPaidOrder] = useState<OrderItem | null>(null);
  const [paidAmount, setPaidAmount] = useState("");
  const [paidSubmitting, setPaidSubmitting] = useState(false);
  const [commissionAction, setCommissionAction] = useState<{
    trade_no: string;
    type: "issue" | "invalid";
  } | null>(null);
  const [destructiveAction, setDestructiveAction] = useState<
    | { trade_no: string; type: "cancelOrder" }
    | { trade_no: string; type: "invalidCommission" }
    | null
  >(null);
  const [destructiveLoading, setDestructiveLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [addPlanId, setAddPlanId] = useState("");
  const [addPeriod, setAddPeriod] = useState("");
  const [addAmount, setAddAmount] = useState("");
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [batchCommissionOpen, setBatchCommissionOpen] = useState(false);
  const [batchCommissionLoading, setBatchCommissionLoading] = useState(false);

  const hasActiveFilters = !!(
    qs.trade_no ||
    qs.type ||
    qs.period ||
    qs.status ||
    qs.commission_status ||
    qs.user_id
  );

  const clearUserFilter = () => {
    setQs({ user_id: "" });
  };

  const clearAllFilters = () => {
    setQs({
      trade_no: "",
      type: "",
      period: "",
      status: "",
      commission_status: "",
      user_id: "",
      page: 1,
    });
  };

  const openDetail = async (o: OrderItem) => {
    try {
      const d = await getOrderDetail(o.id);
      setDetail(d || o);
    } catch {
      setDetail(o);
    }
  };

  const copyTradeNo = async (tradeNo: string) => {
    try {
      await copyToClipboard(tradeNo);
      toast.success(t("common.copy.success"));
    } catch {
      toast.error(t("common.copy.failed"));
    }
  };

  // 后端 filter 对「无 : 操作符」的值会走 LIKE；数值状态类必须用 eq: 精确匹配。
  // 仅筛 commission_status=0 会命中默认 0 且无佣金的订单，需配合 is_commission
  //（有邀请人、已支付/已完成、commission_balance>0）与仪表盘待处理佣金统计对齐。
  // 请求用 query（已写入 URL 的 committed 值），输入框用 qs（含 debounce draft）
  const queryFilters: Array<{ id: string; value: any; logic?: string }> = [];
  if (query.trade_no) queryFilters.push({ id: "trade_no", value: query.trade_no });
  if (query.type) queryFilters.push({ id: "type", value: `eq:${query.type}` });
  if (query.period) queryFilters.push({ id: "period", value: `eq:${query.period}` });
  if (query.status) queryFilters.push({ id: "status", value: `eq:${query.status}` });
  if (query.commission_status) {
    queryFilters.push({
      id: "commission_status",
      value: `eq:${query.commission_status}`,
    });
  }
  if (query.user_id) queryFilters.push({ id: "user_id", value: `eq:${query.user_id}` });

  const isCommissionList = query.commission_status !== "";

  const { data, isLoading } = useQuery({
    queryKey: [
      "orders",
      {
        page: query.page,
        pageSize: query.pageSize,
        trade_no: query.trade_no,
        type: query.type,
        period: query.period,
        status: query.status,
        commission_status: query.commission_status,
        user_id: query.user_id,
        isCommissionList,
      },
    ],
    queryFn: () =>
      fetchOrders({
        current: query.page,
        pageSize: query.pageSize,
        filter: queryFilters.length > 0 ? queryFilters : [],
        ...(isCommissionList ? { is_commission: true } : {}),
      }),
  });

  const orders: OrderItem[] = data?.data || [];
  const total = data?.total || 0;

  const pageIds = orders.map((o) => o.id);
  const allChecked = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const someChecked = pageIds.some((id) => selected.has(id));
  const toggleAll = (checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      pageIds.forEach((id) => (checked ? next.add(id) : next.delete(id)));
      return next;
    });
  };
  const toggleOne = (id: number, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleBatchConfirmCommission = async () => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setBatchCommissionLoading(true);
    try {
      const res: any = await bulkConfirmCommission(ids);
      const count = res?.count ?? 0;
      toast.success(t("order.messages.bulkCommissionConfirmSuccess", { count }));
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ["orders"] });
      setBatchCommissionOpen(false);
    } catch {
      /* toast by api layer */
    } finally {
      setBatchCommissionLoading(false);
    }
  };

  const typeOptions = useMemo(
    () => [
      { value: "__all__", label: t("order.filter.allTypes") },
      ...TYPE_FILTERS.map((o) => ({
        value: o.value,
        label: t(`order.type.${typeKey[o.type]}`),
      })),
    ],
    [t],
  );

  const periodOptions = useMemo(
    () => [
      { value: "__all__", label: t("order.filter.allPeriods") },
      ...PERIOD_FILTERS.map((o) => ({
        value: o.value,
        label: t(o.labelKey),
      })),
    ],
    [t],
  );

  const statusOptions = useMemo(
    () => [
      { value: "__all__", label: t("order.filter.allStatuses") },
      ...STATUS_FILTERS.map((o) => ({
        value: o.value,
        label: t(`order.status.${statusKey[o.status]}`),
      })),
    ],
    [t],
  );

  const commissionOptions = useMemo(
    () => [
      { value: "__all__", label: t("order.filter.allCommissions") },
      ...COMMISSION_FILTERS.map((o) => ({
        value: o.value,
        label: t(`order.commission.${commissionKey[o.status]}`),
      })),
    ],
    [t],
  );

  // 应付口径与后端一致：total + handling（网关实收含手续费，单位分）
  const paidPayable = paidOrder
    ? Number(paidOrder.total_amount ?? 0) +
      Number(paidOrder.handling_amount ?? 0)
    : 0;
  const paidAmountCents = yuanToCents(paidAmount);
  const paidAmountMismatch =
    paidAmount.trim() !== "" && paidAmountCents !== paidPayable;
  const canConfirmPaid =
    !!paidOrder &&
    paidAmountCents !== null &&
    paidAmountCents === paidPayable &&
    !paidSubmitting;

  return (
    <>
      <PageHeader
        title={t("order.title")}
        description={t("order.description")}
        actions={
          <div className="flex w-full gap-2 sm:w-auto">
            <Button
              variant="outline"
              disabled={selected.size === 0}
              onClick={() => setBatchCommissionOpen(true)}
              className="w-full sm:w-auto"
            >
              <CheckCheck className="h-4 w-4" />
              {t("order.actions.batchConfirmCommission", {
                count: selected.size,
              })}
            </Button>
            <Button onClick={() => setAddOpen(true)} className="w-full sm:w-auto">
              <Plus className="h-4 w-4" />
              {t("order.dialog.addOrder")}
            </Button>
          </div>
        }
      />

      <div className="mb-4 space-y-2">
        {qs.user_id && (
          <Badge variant="secondary" className="h-8 gap-2 pl-3 pr-1 font-normal">
            <span className="text-muted-foreground">{t("order.filter.userId")}</span>
            <span className="font-mono tabular-nums">{qs.user_id}</span>
            <button
              type="button"
              onClick={clearUserFilter}
              className="ml-1 rounded-md p-1 outline-none ring-offset-background hover:bg-muted focus:ring-1 focus:ring-ring"
              title={t("order.filter.clear")}
            >
              <X className="h-3 w-3" />
              <span className="sr-only">{t("order.filter.clear")}</span>
            </button>
          </Badge>
        )}
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("order.search.placeholder")}
            value={qs.trade_no}
            onChange={(e) => setQs({ trade_no: e.target.value })}
            className="pl-9"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select
            value={qs.type || "__all__"}
            onValueChange={(v) => setQs({ type: v === "__all__" ? "" : v })}
          >
            <SelectTrigger className="w-full min-w-0 sm:w-[130px]">
              <SelectValue placeholder={t("order.filter.allTypes")} />
            </SelectTrigger>
            <SelectContent>
              {typeOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={qs.period || "__all__"}
            onValueChange={(v) => setQs({ period: v === "__all__" ? "" : v })}
          >
            <SelectTrigger className="w-full min-w-0 sm:w-[130px]">
              <SelectValue placeholder={t("order.filter.allPeriods")} />
            </SelectTrigger>
            <SelectContent>
              {periodOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={qs.status || "__all__"}
            onValueChange={(v) => setQs({ status: v === "__all__" ? "" : v })}
          >
            <SelectTrigger className="w-full min-w-0 sm:w-[130px]">
              <SelectValue placeholder={t("order.filter.allStatuses")} />
            </SelectTrigger>
            <SelectContent>
              {statusOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={qs.commission_status || "__all__"}
            onValueChange={(v) =>
              setQs({ commission_status: v === "__all__" ? "" : v })
            }
          >
            <SelectTrigger className="w-full min-w-0 sm:w-[150px]">
              <SelectValue placeholder={t("order.filter.allCommissions")} />
            </SelectTrigger>
            <SelectContent>
              {commissionOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="col-span-2 h-9 gap-2 justify-self-start text-muted-foreground sm:col-span-1"
              onClick={clearAllFilters}
            >
              <FilterX className="h-4 w-4" />
              {t("order.filter.clearAll")}
            </Button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={allChecked ? true : someChecked ? "indeterminate" : false}
                  onCheckedChange={(v) => toggleAll(!!v)}
                  aria-label={t("order.table.columns.select")}
                />
              </TableHead>
              <TableHead className="min-w-0 whitespace-nowrap">
                {t("order.table.columns.tradeNo")}
              </TableHead>
              <TableHead className="hidden sm:table-cell">
                {t("order.table.columns.type")}
              </TableHead>
              <TableHead className="hidden min-w-0 md:table-cell">
                {t("order.table.columns.user")}
              </TableHead>
              <TableHead className="min-w-0">
                {t("order.table.columns.plan")}
              </TableHead>
              <TableHead className="text-right whitespace-nowrap">
                {t("order.table.columns.amount")}
              </TableHead>
              <TableHead className="hidden sm:table-cell">
                {t("order.table.columns.status")}
              </TableHead>
              <TableHead className="hidden lg:table-cell">
                {t("order.table.columns.commission")}
              </TableHead>
              <TableHead className="w-12 text-right sm:w-[56px]">
                {t("order.table.columns.actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: COL_COUNT }).map((_, j) => (
                    <TableCell
                      key={j}
                      className={cn(
                        j === 2 && "hidden sm:table-cell",
                        j === 3 && "hidden md:table-cell",
                        j === 6 && "hidden sm:table-cell",
                        j === 7 && "hidden lg:table-cell",
                        j === 0 && "w-10",
                      )}
                    >
                      <Skeleton
                        className={cn("h-4 w-full", j === 1 && "h-9 w-44")}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : orders.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={COL_COUNT}>
                  <EmptyState
                    icon={<ShoppingCart className="h-10 w-10" />}
                    message={t("common.table.noData")}
                  />
                </TableCell>
              </TableRow>
            ) : (
              orders.map((o) => {
                const email = orderEmail(o);
                const amount = o.actual_amount ?? o.total_amount;
                const commission = Number(o.commission_balance ?? 0);
                const hasCommission = commission > 0;
                const pending = o.status === 0;
                const busy =
                  paidOrder?.trade_no === o.trade_no ||
                  commissionAction?.trade_no === o.trade_no ||
                  !!destructiveAction;

                const typeBadge = (
                  <Badge
                    variant="outline"
                    className={cn(
                      "h-5 shrink-0 whitespace-nowrap border px-2 text-sm font-normal sm:px-3 sm:text-sm",
                      typeTone[o.type as number],
                    )}
                  >
                    {t(
                      `order.type.${typeKey[o.type as number] ?? o.type}`,
                      String(o.type),
                    )}
                  </Badge>
                );

                const statusBadge = (
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-2 w-2 shrink-0 rounded-full",
                        statusDot[o.status as number] ?? "bg-muted-foreground",
                      )}
                    />
                    <Badge
                      variant={
                        statusVariant[o.status as number] ?? "secondary"
                      }
                      className="h-5 shrink-0 whitespace-nowrap px-2 text-sm font-normal sm:px-3 sm:text-sm"
                    >
                      {t(
                        `order.status.${statusKey[o.status as number] ?? o.status}`,
                        String(o.status),
                      )}
                    </Badge>
                  </div>
                );

                const userCell = email ? (
                  <button
                    type="button"
                    className="max-w-full truncate text-left text-sm text-primary underline-offset-2 hover:underline focus:outline-none focus:ring-1 focus:ring-ring rounded-md"
                    title={email}
                    onClick={() =>
                      navigate(
                        `${adminPath("user")}?email=${encodeURIComponent(email)}`,
                      )
                    }
                  >
                    {email}
                  </button>
                ) : o.user_id ? (
                  <span className="font-mono text-sm text-muted-foreground">
                    #{o.user_id}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                );

                return (
                  <TableRow
                    key={o.id}
                    className={cn(
                      "group",
                      o.status === 2 && "bg-destructive/[0.02]",
                      o.status === 3 && "bg-emerald-500/[0.02]",
                    )}
                  >
                    <TableCell className="align-top sm:align-middle">
                      <Checkbox
                        checked={selected.has(o.id)}
                        onCheckedChange={(v) => toggleOne(o.id, !!v)}
                        aria-label={t("order.table.columns.select")}
                      />
                    </TableCell>
                    <TableCell className="align-top sm:align-middle">
                      <div className="min-w-0 space-y-1">
                        <div className="flex min-w-0 items-center gap-1">
                          <button
                            type="button"
                            className="max-w-[11rem] truncate font-mono text-sm text-primary underline-offset-2 hover:underline focus:outline-none focus:ring-1 focus:ring-ring rounded-md sm:max-w-none sm:whitespace-nowrap"
                            title={o.trade_no}
                            onClick={() => openDetail(o)}
                          >
                            {o.trade_no}
                          </button>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="hidden h-6 w-6 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 sm:inline-flex"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void copyTradeNo(o.trade_no);
                                }}
                              >
                                <Copy className="h-3 w-3" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {t("order.actions.copyTradeNo")}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                        <p className="text-sm text-muted-foreground tabular-nums">
                          {formatDate(o.created_at)}
                        </p>
                        {/* 窄屏：类型/状态/用户并入订单号列 */}
                        <div className="flex flex-wrap items-center gap-1 pt-1 sm:hidden">
                          {typeBadge}
                          {statusBadge}
                        </div>
                        <div className="min-w-0 md:hidden">{userCell}</div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {typeBadge}
                    </TableCell>
                    <TableCell className="hidden min-w-0 md:table-cell">
                      <div className="max-w-[180px] truncate">{userCell}</div>
                    </TableCell>
                    <TableCell className="min-w-0 align-top sm:align-middle">
                      <div className="min-w-0 space-y-1">
                        <p
                          className="line-clamp-2 text-sm font-medium sm:line-clamp-1 sm:truncate"
                          title={
                            o.plan?.name ||
                            (o.plan_id ? `#${o.plan_id}` : undefined)
                          }
                        >
                          {o.plan?.name ||
                            (o.plan_id ? `#${o.plan_id}` : "—")}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {t(`order.period.${o.period}`, o.period)}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell className="text-right align-top sm:align-middle">
                      <div className="flex flex-col items-end gap-1">
                        <span className="tabular-nums text-sm font-semibold tracking-tight">
                          {formatCurrency(amount)}
                        </span>
                        {/* 窄屏：佣金并入金额列 */}
                        {hasCommission && (
                          <span className="max-w-[6.5rem] truncate text-sm text-muted-foreground tabular-nums lg:hidden">
                            {formatCurrency(commission)} ·{" "}
                            {t(
                              `order.commission.${commissionKey[o.commission_status as number] ?? o.commission_status}`,
                              String(o.commission_status),
                            )}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {statusBadge}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {hasCommission ? (
                        <div className="space-y-1">
                          <p className="tabular-nums text-sm font-medium">
                            {formatCurrency(commission)}
                          </p>
                          <Badge
                            variant={
                              commissionVariant[
                                o.commission_status as number
                              ] ?? "secondary"
                            }
                            className="h-5 whitespace-nowrap font-normal"
                          >
                            {t(
                              `order.commission.${commissionKey[o.commission_status as number] ?? o.commission_status}`,
                              String(o.commission_status),
                            )}
                          </Badge>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right align-top transition-opacity sm:align-middle md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:group-focus-within:pointer-events-auto md:group-focus-within:opacity-100 md:has-[[data-state=open]]:pointer-events-auto md:has-[[data-state=open]]:opacity-100">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            disabled={busy}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {busy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <MoreHorizontal className="h-4 w-4" />
                            )}
                            <span className="sr-only">
                              {t("order.actions.openMenu")}
                            </span>
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem onClick={() => openDetail(o)}>
                            <Eye className="h-4 w-4" />
                            {t("order.actions.view")}
                          </DropdownMenuItem>
                          {pending && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                disabled={busy}
                                onClick={() => {
                                  setPaidAmount("");
                                  setPaidOrder(o);
                                }}
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                {t("order.actions.markAsPaid")}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={busy}
                                className="text-destructive focus:text-destructive"
                                onClick={() => {
                                  setDestructiveAction({
                                    trade_no: o.trade_no,
                                    type: "cancelOrder",
                                  });
                                }}
                              >
                                <XCircle className="h-4 w-4" />
                                {t("order.actions.cancel")}
                              </DropdownMenuItem>
                            </>
                          )}
                          {hasCommission && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                disabled={
                                  busy || o.commission_status === 1
                                }
                                onClick={async () => {
                                  if (commissionAction || destructiveAction)
                                    return;
                                  setCommissionAction({
                                    trade_no: o.trade_no,
                                    type: "issue",
                                  });
                                  try {
                                    await updateOrder({
                                      trade_no: o.trade_no,
                                      commission_status: 1,
                                    });
                                    toast.success(
                                      t("order.messages.commissionIssueSuccess"),
                                    );
                                    qc.invalidateQueries({
                                      queryKey: ["orders"],
                                    });
                                  } catch {
                                  } finally {
                                    setCommissionAction(null);
                                  }
                                }}
                              >
                                <Send className="h-4 w-4" />
                                {t("order.actions.issue")}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={
                                  busy || o.commission_status === 3
                                }
                                className="text-destructive focus:text-destructive"
                                onClick={() => {
                                  setDestructiveAction({
                                    trade_no: o.trade_no,
                                    type: "invalidCommission",
                                  });
                                }}
                              >
                                <Ban className="h-4 w-4" />
                                {t("order.actions.invalid")}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        <Pagination
          page={qs.page}
          pageSize={qs.pageSize}
          total={total}
          onPageChange={(p) => setQs({ page: p })}
          onPageSizeChange={(s) => setQs({ pageSize: s, page: 1 })}
        />
      </div>

      <OrderDetailDialog
        order={detail}
        onOpenChange={(v) => !v && setDetail(null)}
      />

      <ConfirmDialog
        open={!!destructiveAction}
        onOpenChange={(v) => !v && setDestructiveAction(null)}
        title={
          destructiveAction?.type === "cancelOrder"
            ? t("order.actions.cancel")
            : t("order.actions.invalid")
        }
        description={
          destructiveAction?.type === "cancelOrder"
            ? t("order.messages.cancelConfirm")
            : t("order.messages.commissionInvalidConfirm")
        }
        variant="destructive"
        loading={destructiveLoading}
        onConfirm={async () => {
          if (!destructiveAction) return;
          setDestructiveLoading(true);
          try {
            if (destructiveAction.type === "cancelOrder") {
              await cancelOrder(destructiveAction.trade_no);
              toast.success(t("order.messages.cancelSuccess"));
            } else {
              await updateOrder({
                trade_no: destructiveAction.trade_no,
                commission_status: 3,
              });
              toast.success(t("order.messages.commissionInvalidSuccess"));
            }
            qc.invalidateQueries({ queryKey: ["orders"] });
            setDestructiveAction(null);
          } catch {
          } finally {
            setDestructiveLoading(false);
          }
        }}
      />

      <ConfirmDialog
        open={batchCommissionOpen}
        onOpenChange={(v) => !batchCommissionLoading && setBatchCommissionOpen(v)}
        title={t("order.actions.batchConfirmCommissionConfirmTitle")}
        description={t("order.messages.bulkCommissionConfirmConfirm", {
          count: selected.size,
        })}
        confirmText={t("order.actions.batchConfirmCommissionConfirmButton")}
        loading={batchCommissionLoading}
        onConfirm={handleBatchConfirmCommission}
      />

      <Dialog
        open={!!paidOrder}
        onOpenChange={(v) => {
          if (paidSubmitting) return;
          if (!v) {
            setPaidOrder(null);
            setPaidAmount("");
          }
        }}
      >
        <DialogContent className="max-w-md max-h-[90vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-6 pt-6 pb-2 shrink-0">
            <DialogTitle>{t("order.actions.markAsPaid")}</DialogTitle>
            {paidOrder && (
              <DialogDescription className="font-mono">
                {paidOrder.trade_no}
              </DialogDescription>
            )}
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 px-6 py-4">
            <p className="text-sm text-muted-foreground tabular-nums">
              {t("order.dialog.fields.payableAmount", "应付金额")}:{" "}
              <span className="font-semibold text-foreground">
                {formatCurrency(paidPayable)}
              </span>
            </p>
            <div className="space-y-2">
              <Label>
                {t("order.dialog.fields.paidAmount", "实收金额")} (
                {t("common.currency.yuan")})
              </Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                disabled={paidSubmitting}
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                placeholder={t("order.dialog.placeholders.amount")}
                aria-invalid={paidAmountMismatch}
              />
              {paidAmountMismatch && (
                <p className="text-sm text-destructive">
                  {t(
                    "order.messages.markPaidAmountMismatch",
                    "实收金额与应付金额不一致",
                  )}
                </p>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2 border-t px-6 py-4 shrink-0">
            <Button
              variant="outline"
              disabled={paidSubmitting}
              onClick={() => {
                setPaidOrder(null);
                setPaidAmount("");
              }}
            >
              {t("order.dialog.actions.cancel")}
            </Button>
            <Button
              disabled={!canConfirmPaid}
              onClick={async () => {
                if (!paidOrder || paidAmountCents === null) return;
                setPaidSubmitting(true);
                try {
                  await markAsPaid(paidOrder.trade_no, paidAmountCents);
                  toast.success(t("order.messages.markPaidSuccess"));
                  qc.invalidateQueries({ queryKey: ["orders"] });
                  setPaidOrder(null);
                  setPaidAmount("");
                } catch {
                  /* toast by api layer */
                } finally {
                  setPaidSubmitting(false);
                }
              }}
            >
              {paidSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("order.dialog.actions.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={addOpen}
        onOpenChange={(v) => {
          setAddOpen(v);
          if (!v) {
            setAddEmail("");
            setAddPlanId("");
            setAddPeriod("");
            setAddAmount("");
          }
        }}
      >
        <DialogContent className="max-w-md max-h-[90vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-6 pt-6 pb-2 shrink-0">
            <DialogTitle>{t("order.dialog.assignOrder")}</DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 px-6 py-4">
            <div className="space-y-2">
              <Label>{t("order.dialog.fields.userEmail")}</Label>
              <Input
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                placeholder={t("order.dialog.placeholders.email")}
              />
            </div>
            <div className="space-y-2">
              <Label>{t("order.dialog.fields.subscriptionPlan")}</Label>
              <Select value={addPlanId} onValueChange={setAddPlanId}>
                <SelectTrigger>
                  <SelectValue
                    placeholder={t("order.dialog.placeholders.plan")}
                  />
                </SelectTrigger>
                <SelectContent>
                  {plans.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("order.dialog.fields.orderPeriod")}</Label>
              <Select value={addPeriod} onValueChange={setAddPeriod}>
                <SelectTrigger>
                  <SelectValue
                    placeholder={t("order.dialog.placeholders.period")}
                  />
                </SelectTrigger>
                <SelectContent>
                  {ASSIGN_PERIODS.map((v) => (
                    <SelectItem key={v} value={v}>
                      {t(`order.period.${v}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>
                {t("order.dialog.fields.paymentAmount")} (
                {t("common.currency.yuan")})
              </Label>
              <Input
                type="number"
                step="0.01"
                value={addAmount}
                onChange={(e) => setAddAmount(e.target.value)}
                placeholder={t("order.dialog.placeholders.amount")}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 border-t px-6 py-4 shrink-0">
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              {t("order.dialog.actions.cancel")}
            </Button>
            <Button
              disabled={addSubmitting}
              onClick={async () => {
                if (!addEmail || !addPlanId || !addPeriod) return;
                setAddSubmitting(true);
                try {
                  await assignOrder({
                    email: addEmail,
                    plan_id: Number(addPlanId),
                    period: addPeriod as any,
                    total_amount: Number(addAmount || 0),
                  });
                  toast.success(t("order.messages.addSuccess"));
                  setAddOpen(false);
                  qc.invalidateQueries({ queryKey: ["orders"] });
                } catch {
                } finally {
                  setAddSubmitting(false);
                }
              }}
            >
              {addSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("order.dialog.actions.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function OrderDetailDialog({
  order,
  onOpenChange,
}: {
  order: OrderItem | null;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (!order) return null;

  const email = orderEmail(order);
  const showCommission = Number(order.commission_balance ?? 0) > 0;

  const basicFields = [
    {
      label: t("order.table.columns.status"),
      value: (
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              statusDot[order.status as number] ?? "bg-muted-foreground",
            )}
          />
          <Badge
            variant={statusVariant[order.status as number] ?? "secondary"}
            className="h-5 font-normal"
          >
            {t(
              `order.status.${statusKey[order.status as number] ?? order.status}`,
              String(order.status),
            )}
          </Badge>
        </div>
      ),
    },
    {
      label: t("order.table.columns.type"),
      value: (
        <Badge
          variant="outline"
          className={cn(
            "h-5 border font-normal",
            typeTone[order.type as number],
          )}
        >
          {t(
            `order.type.${typeKey[order.type as number] ?? order.type}`,
            String(order.type),
          )}
        </Badge>
      ),
    },
    {
      label: t("order.dialog.fields.userEmail"),
      value: email ? (
        <button
          type="button"
          className="cursor-pointer text-primary underline-offset-2 hover:underline focus:outline-none focus:ring-1 focus:ring-ring rounded-md"
          onClick={() =>
            navigate(
              `${adminPath("user")}?email=${encodeURIComponent(email)}`,
            )
          }
        >
          {email}
        </button>
      ) : order.user_id ? (
        `#${order.user_id}`
      ) : (
        "—"
      ),
    },
    { label: t("order.table.columns.tradeNo"), value: order.trade_no },
    {
      label: t("order.dialog.fields.callbackNo"),
      value: order.callback_no || "—",
    },
    {
      label: t("order.dialog.fields.subscriptionPlan"),
      value:
        order.plan?.name || (order.plan_id ? `#${order.plan_id}` : "—"),
    },
    {
      label: t("order.dialog.fields.orderPeriod"),
      value: t(`order.period.${order.period}`, order.period),
    },
  ];

  const amountFields = [
    {
      label: t("order.dialog.fields.paymentAmount"),
      value: (
        <span className="font-semibold tabular-nums">
          {formatCurrency(order.actual_amount ?? order.total_amount ?? 0)}
        </span>
      ),
    },
    {
      label: t("order.dialog.fields.discountAmount"),
      value: formatCurrency(order.discount_amount ?? 0),
    },
    {
      label: t("order.dialog.fields.balancePayment"),
      value: formatCurrency(order.balance_amount ?? 0),
    },
    {
      label: t("order.dialog.fields.refundAmount"),
      value: formatCurrency(order.refund_amount ?? 0),
    },
  ];

  const commissionFields = showCommission
    ? [
        {
          label: t("order.dialog.fields.commissionAmount"),
          value: (
            <span className="font-semibold tabular-nums">
              {formatCurrency(order.commission_balance ?? 0)}
            </span>
          ),
        },
        {
          label: t("order.dialog.fields.commissionStatus"),
          value:
            order.commission_status !== undefined ? (
              <Badge
                variant={
                  commissionVariant[order.commission_status as number] ??
                  "secondary"
                }
                className="h-5 font-normal"
              >
                {t(
                  `order.commission.${commissionKey[order.commission_status as number] ?? order.commission_status}`,
                  String(order.commission_status),
                )}
              </Badge>
            ) : (
              "—"
            ),
        },
      ]
    : [];

  const timeFields = [
    {
      label: t("order.dialog.fields.createdAt"),
      value: formatDate(order.created_at),
    },
    {
      label: t("order.dialog.fields.updatedAt"),
      value: formatDate(order.updated_at),
    },
  ];

  const sections = [
    { title: t("order.dialog.basicInfo"), fields: basicFields },
    { title: t("order.dialog.amountInfo"), fields: amountFields },
    ...(showCommission
      ? [{ title: t("order.dialog.commissionInfo"), fields: commissionFields }]
      : []),
    { title: t("order.dialog.timeInfo"), fields: timeFields },
  ];

  return (
    <Dialog open={!!order} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-2 shrink-0">
          <DialogTitle>{t("order.dialog.title")}</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            <Badge
              variant={statusVariant[order.status as number] ?? "secondary"}
              className="h-5 font-normal"
            >
              {t(
                `order.status.${statusKey[order.status as number] ?? order.status}`,
                String(order.status),
              )}
            </Badge>
            <span className="font-mono text-sm">#{order.trade_no}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 overflow-y-auto space-y-5 px-6 py-4">
          {sections.map((section) => (
            <div key={section.title} className="space-y-3">
              <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
                {section.title}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {section.fields.map((f) => (
                  <div key={f.label as string} className="space-y-1">
                    <p className="text-sm text-muted-foreground">{f.label}</p>
                    <div className="text-sm font-medium">{f.value ?? "—"}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
