"use client"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu";

import { useState, useEffect, useCallback, useMemo } from "react"
import { Loader2, AlertTriangle, Settings, Plus, X, Factory, History, Eye, Search, XCircle } from "lucide-react"
import { format } from "date-fns"
import * as XLSX from "xlsx"
import { supabase } from "@/lib/supabase"
import { useAuth, FIRM_MAP } from "@/lib/auth"
import { normalizeKey, filterDataByFirm, findMatchingRow } from "@/lib/matching-utils"

// Shadcn UI components
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup, SelectLabel } from "@/components/ui/select"
import { Toaster } from "@/components/ui/toaster"
import { Textarea } from "@/components/ui/textarea"

// Type Definitions
interface RawMaterial {
  name: string
  quantity: number | string
}

interface ColumnMeta {
  header: string
  dataKey: string
  alwaysVisible?: boolean
  toggleable?: boolean
}

interface ProductionItem {
  _rowIndex: number
  productionId?: number | string
  jobCardNo: string
  firmName: string

  supervisorName: string
  deliveryOrderNo: string
  partyName: string
  productName: string
  orderQuantity: number
  plannedDate?: string
  dateOfProduction: string
  shift: string
  notes: string
  quantity: number
  expectedDeliveryDate: string
  priority: string
  actualQuantity: number
  totalMade: number
  productRate: number
}

interface HistoryItem extends ProductionItem {
  timestamp?: string
  rawMaterials: RawMaterial[]
  machineHours: string
  remarks?: string
  productionTimestamp?: string
  serialNumber?: string
  quantityFG?: string
  status?: string
  cancelQty?: number
  cancelRemarks?: string
  isCancelledPlaceholder?: boolean
}

interface CompositionItem {
  id: number
  compositionNo: string
  orderNo: string
  productName: string
  materials: { name: string; percentage: number }[]
  variableCost: number
  manufacturingCost: number
  sellingPrice: number
}



// Constants
const JOBCARDS_TABLE = "jobcards"
const KYC_TABLE = "kyc"
const ACTUAL_PRODUCTION_TABLE = "actual_production"

// Lowercase + collapse all whitespace (incl. non-breaking spaces / tabs) so
// names like "Pasheat-CLC PP Bags 25 Kg" match the exclusion list.
const normalizeMaterialName = (name: unknown) =>
  String(name ?? "").replace(/\s+/g, " ").trim().toLowerCase()
const PRODUCTION_TABLE = "production"
const COSTING_RESPONSE_TABLE = "costing_response"

// Add this function after the constants section
const formatMachineHours = (hours: any) => {
  if (!hours || hours === "-") return "-"
  const hoursStr = String(hours)
  
  // If it's already in HH:MM:SS format
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(hoursStr)) return hoursStr
  
  // If it's a numeric value (decimal hours)
  const numHours = Number.parseFloat(hoursStr)
  if (!isNaN(numHours)) {
    const wholeHours = Math.floor(numHours)
    const minutes = Math.floor((numHours - wholeHours) * 60)
    const seconds = Math.floor(((numHours - wholeHours) * 60 - minutes) * 60)
    return `${wholeHours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`
  }
  
  // If it's a date string/object
  const date = new Date(hours)
  if (!isNaN(date.getTime())) {
    const h = date.getHours()
    const m = date.getMinutes()
    const s = date.getSeconds()
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
  }

  return hoursStr
}

// Column Definitions
const PENDING_COLUMNS_META = [
  { header: "Action", dataKey: "actionColumn", alwaysVisible: true, toggleable: false },
  { header: "Row ID", dataKey: "_rowIndex", toggleable: true },
  { header: "ID", dataKey: "productionId", toggleable: true },
  { header: "Job Card No.", dataKey: "jobCardNo", alwaysVisible: true, toggleable: false },
  { header: "Firm Name", dataKey: "firmName", toggleable: true },
  { header: "Delivery Order No.", dataKey: "deliveryOrderNo", toggleable: true },
  { header: "Party Name", dataKey: "partyName", toggleable: true },
  { header: "Product", dataKey: "productName", toggleable: true },
  { header: "Qty", dataKey: "quantity", toggleable: true },
  { header: "Total Made", dataKey: "totalMade", toggleable: true },
  { header: "Expected Delivery Date", dataKey: "expectedDeliveryDate", toggleable: true },
  { header: "Planned Date", dataKey: "plannedDate", toggleable: true },
  { header: "Priority", dataKey: "priority", toggleable: true },
  { header: "Date of Production", dataKey: "dateOfProduction", toggleable: true },
  { header: "Supervisor Name", dataKey: "supervisorName", toggleable: true },
  { header: "Shift", dataKey: "shift", toggleable: true },
]

const HISTORY_COLUMNS_META = [
  { header: "Planned Date", dataKey: "plannedDate", toggleable: true },
  { header: "Actual Date", dataKey: "timestamp", toggleable: true },
  { header: "Row ID", dataKey: "_rowIndex", toggleable: true },
  { header: "ID", dataKey: "productionId", toggleable: true },
  { header: "Job Card No.", dataKey: "jobCardNo", alwaysVisible: true, toggleable: false },
  { header: "Status", dataKey: "status", alwaysVisible: true, toggleable: false },
  { header: "Firm Name", dataKey: "firmName", toggleable: true },
  { header: "Delivery Order No.", dataKey: "deliveryOrderNo", toggleable: true },
  { header: "Party Name", dataKey: "partyName", toggleable: true },
  { header: "Product", dataKey: "productName", toggleable: true },
  { header: "Qty", dataKey: "quantity", toggleable: true },
  { header: "Total Made", dataKey: "totalMade", toggleable: true },
  { header: "Cancel Qty", dataKey: "cancelQty", toggleable: true },
  { header: "Actual Quantity", dataKey: "actualQuantity", toggleable: true },
  { header: "Expected Delivery Date", dataKey: "expectedDeliveryDate", toggleable: true },
  { header: "Priority", dataKey: "priority", toggleable: true },
  { header: "Date of Production", dataKey: "dateOfProduction", toggleable: true },
  { header: "Supervisor Name", dataKey: "supervisorName", toggleable: true },
  { header: "Shift", dataKey: "shift", toggleable: true },
  { header: "Raw Materials", dataKey: "rawMaterials", toggleable: true },
  { header: "Machine Hours", dataKey: "machineHours", toggleable: true },
  { header: "Cancel Remarks", dataKey: "cancelRemarks", toggleable: true },
  { header: "Remarks", dataKey: "remarks", toggleable: true }, // Add this
  { header: "Serial No.", dataKey: "serialNumber", toggleable: true }, // Optional
]
const initialFormData = {
  quantityFG: "",
  productionDate: "",
  rawMaterials: [] as RawMaterial[],
  machineRunningHour: "",
  remarks: "",
}

const hasValue = (value: any) => {
  if (value === null || value === undefined) return false
  const normalized = String(value).trim().toLowerCase()
  return normalized !== "" && normalized !== "-" && normalized !== "null" && normalized !== "undefined"
}

const isCancelledStatus = (value: any) => String(value || "").trim().toLowerCase() === "cancelled"

const hasCompletedProductionFlag = (value: any) => hasValue(value) && normalizeKey(value) !== "0"

const makeProductionRecordKey = (jobCardNo: any, orderNo: any, productName: any) =>
  `${normalizeKey(jobCardNo)}::${normalizeKey(orderNo)}::${normalizeKey(productName)}`

const parseDDMMYYYY = (dateStr: string) => {
  if (!dateStr || dateStr === "-") return null
  const parts = dateStr.split('/')
  if (parts.length === 3) {
    const day = parseInt(parts[0], 10)
    const month = parseInt(parts[1], 10) - 1
    const year = parseInt(parts[2], 10)
    const fullYear = year < 100 ? 2000 + year : year
    return new Date(fullYear, month, day)
  }
  return null
}

export default function ProductionPage() {
  const { user } = useAuth()
  const [pendingProductions, setPendingProductions] = useState<ProductionItem[]>([])
  const [historyProductions, setHistoryProductions] = useState<HistoryItem[]>([])
  const [compositions, setCompositions] = useState<CompositionItem[]>([])
  const [materialsList, setMaterialsList] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedJobCard, setSelectedJobCard] = useState<ProductionItem | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isCancelJcDialogOpen, setIsCancelJcDialogOpen] = useState(false)
  const [cancelJcRemarks, setCancelJcRemarks] = useState("")
  const [cancelJcQty, setCancelJcQty] = useState("")
  const [activeTab, setActiveTab] = useState("pending")
  const [visiblePendingColumns, setVisiblePendingColumns] = useState<Record<string, boolean>>({})
  const [visibleHistoryColumns, setVisibleHistoryColumns] = useState<Record<string, boolean>>({})
  const [formData, setFormData] = useState(initialFormData)
  // RM Summary states
  const [summaryStartDate, setSummaryStartDate] = useState("")
  const [summaryEndDate, setSummaryEndDate] = useState("")
  const [summaryProduct, setSummaryProduct] = useState("all")
  const [summaryMaterial, setSummaryMaterial] = useState("all")
  const [formErrors, setFormErrors] = useState<Record<string, string | null>>({})
  const [viewingMaterials, setViewingMaterials] = useState<{ rowId: number | string; materials: RawMaterial[] } | null>(null)
  const [editedViewingMaterials, setEditedViewingMaterials] = useState<RawMaterial[]>([])
  const [kycPriceMap, setKycPriceMap] = useState<Record<string, number>>({})
  const isAdmin = user?.role?.toLowerCase() === "admin"

  const [searchQuery, setSearchQuery] = useState("")
  const [firmFilter, setFirmFilter] = useState<string[]>([]);
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")


  useEffect(() => {
    const initializeVisibility = (columnsMeta: ColumnMeta[]) => {
      const visibility: Record<string, boolean> = {}
      columnsMeta.forEach((col) => {
        visibility[col.dataKey] = col.alwaysVisible !== false
      })
      return visibility
    }

    setVisiblePendingColumns(initializeVisibility(PENDING_COLUMNS_META))
    setVisibleHistoryColumns(initializeVisibility(HISTORY_COLUMNS_META))
  }, [])

  const loadAllData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [
        { data: jobCardsData, error: jobCardsErr },
        { data: kycData, error: kycErr },
        { data: actualProductionData, error: actualProdErr },
        { data: productionData, error: prodErr },
        { data: costingData, error: costingErr },
        masterRes
      ] = await Promise.all([
        supabase.from(JOBCARDS_TABLE).select("*"),
        supabase.from(KYC_TABLE).select("*"),
        supabase.from(ACTUAL_PRODUCTION_TABLE).select("*"),
        supabase.from(PRODUCTION_TABLE).select("*"),
        supabase.from(COSTING_RESPONSE_TABLE).select("*").order("id", { ascending: false }),
        Promise.resolve(supabase.from("master").select("*")).catch(() => ({ data: [], error: null }))
      ])
      const masterData = (masterRes as any)?.data || []

      if (jobCardsErr) throw jobCardsErr
      if (kycErr) throw kycErr
      if (actualProdErr) throw actualProdErr
      if (prodErr) throw prodErr

      // 1. Process Actual Production Logs for History
      const actualProductionRecords = (actualProductionData || []).map((row: any) => {
        const materials = []
        for (let i = 1; i <= 20; i++) {
          const name = row[`Raw Material Name ${i}`]
          const quantity = row[`Quantity Of Raw Material ${i}`]
          if (name && String(name).trim() !== "") {
            materials.push({ 
              name: String(name).trim(), 
              quantity: quantity || 0 
            })
          }
        }
        
        return {
          id: row.id,
          jobCardNo: String(row["Job Card No."] || "").trim(),
          timestamp: row["Timestamp"] ? format(new Date(row["Timestamp"]), "dd/MM/yyyy HH:mm:ss") : "",
          firmName: String(row["FIRM Name"] || "").trim(),
          dateOfProduction: row["Date Of Production"] ? format(new Date(row["Date Of Production"]), "dd/MM/yyyy") : "",
          supervisorName: String(row["Name Of Supervisor"] || "").trim(),
          productName: String(row["Product Name"] || "").trim(),
          orderNo: String(row["Order No."] || "").trim(),
          quantityFG: String(row["Quantity Of FG"] || ""),
          serialNumber: String(row["Serial Number"] || ""),
          machineHours: row["Machine Running hour"] || "-",
          remarks: row["Remarks1"] || "",
          rawMaterials: materials,
          status: String(row["Status"] || "active").toLowerCase(),
        }
      }).filter(r => r.jobCardNo)

      const productionRecordsMap = new Map()
      const productionRecordsByJobCard = new Map()
      actualProductionRecords.forEach(record => {
        productionRecordsMap.set(makeProductionRecordKey(record.jobCardNo, record.orderNo, record.productName), record)
        if (!productionRecordsByJobCard.has(record.jobCardNo)) productionRecordsByJobCard.set(record.jobCardNo, [])
        productionRecordsByJobCard.get(record.jobCardNo).push(record)
      })

      // Live "Total Made" per job card, summed straight from the actual production
      // log. The jobcards table also keeps its own "Total Made" counter (updated as a
      // second, separate write right after each production entry is inserted), and that
      // counter can drift or stay null if that second write never completes. Summing the
      // production log here keeps the displayed total accurate even when that happens.
      const actualMadeByJobCard = new Map<string, number>()
      actualProductionRecords.forEach((record: any) => {
        if (isCancelledStatus(record.status)) return
        const key = `${normalizeKey(record.jobCardNo)}::${normalizeKey(record.firmName)}`
        actualMadeByJobCard.set(key, (actualMadeByJobCard.get(key) || 0) + Number(record.quantityFG || 0))
      })
      const getLiveTotalMade = (jobCardNo: any, firmName: any, storedTotalMade: number) => {
        const key = `${normalizeKey(jobCardNo)}::${normalizeKey(firmName)}`
        return actualMadeByJobCard.has(key) ? actualMadeByJobCard.get(key)! : storedTotalMade
      }

      const findActualProductionRecord = (jobCardNo: string, orderNo: string, productName: string) => {
        const exact = productionRecordsMap.get(makeProductionRecordKey(jobCardNo, orderNo, productName))
        if (exact) return exact
        const jobCardRows = productionRecordsByJobCard.get(jobCardNo) || []
        return jobCardRows.find(
          (record: any) => normalizeKey(record.orderNo) === normalizeKey(orderNo) && normalizeKey(record.productName) === normalizeKey(productName)
        ) || jobCardRows.find(
          (record: any) => normalizeKey(record.productName) === normalizeKey(productName)
        ) || (jobCardRows.length === 1 ? jobCardRows[0] : null)
      }

      // 2. Process Pending Job Cards
      // Condition: Actual 1 is NOT null AND Time Delay 1 IS null (as per original logic)
      const findProductionInfo = (deliveryOrderNo: string, productName: string) => {
        return findMatchingRow(
          productionData || [],
          deliveryOrderNo,
          productName,
          (p: any) => String(p["Delivery Order No."] || ""),
          (p: any) => String(p["Product Name"] || "")
        );
      }
      // A DO+product can have more than one production row (a split-quantity
      // order line by line), which findProductionInfo above can't tell apart.
      // A job card stamped with its own "Production Id" (the exact row it was
      // created from) resolves that unambiguously.
      const productionById = new Map<number, any>()
      ;(productionData || []).forEach((p: any) => {
        if (p.id !== null && p.id !== undefined) productionById.set(Number(p.id), p)
      })
      const findProductionInfoForJobCard = (jc: any, deliveryOrderNo: string, productName: string) => {
        if (jc && jc["Production Id"] !== null && jc["Production Id"] !== undefined) {
          const byId = productionById.get(Number(jc["Production Id"]))
          if (byId) return byId
        }
        return findProductionInfo(deliveryOrderNo, productName)
      }

      const pending = (jobCardsData || [])
        .filter(row => {
          if (isCancelledStatus(row["Status"])) return false

          const targetQuantity = Number(row["Quantity"] || 0)
          const totalMade = getLiveTotalMade(row["JC-Job Card Number"], row["Firm Name"], Number(row["Total Made"] || 0))
          if (targetQuantity > 0) return totalMade < targetQuantity

          return !hasCompletedProductionFlag(row["Time Delay 1"])
        })
        .map((row: any) => {
          const prodInfo = findProductionInfoForJobCard(
            row,
            String(row["Delivery Order No."] || ""),
            String(row["Product Name"] || "")
          )
          return {
            _rowIndex: row.id,
            productionId: prodInfo?.id ?? "",
            jobCardNo: String(row["JC-Job Card Number"] || ""),
            firmName: String(row["Firm Name"] || ""),
            supervisorName: String(row["Supervisor Name"] || ""),
            deliveryOrderNo: String(row["Delivery Order No."] || ""),
            partyName: String(row["Party Name"] || prodInfo?.["Party Name"] || ""),
            productName: String(row["Product Name"] || ""),
            orderQuantity: Number(row["Quantity"] || 0),
            totalMade: getLiveTotalMade(row["JC-Job Card Number"], row["Firm Name"], Number(row["Total Made"] || 0)),
            dateOfProduction: row["Date Of Production"] ? format(new Date(row["Date Of Production"]), "dd/MM/yyyy") : "",
            // "Planned 1" is never written on jobcards; a job card is due for
            // production from the moment it is created (its Timestamp).
            plannedDate: (row["Planned 1"] || row["Timestamp"]) ? format(new Date(row["Planned 1"] || row["Timestamp"]), "dd/MM/yyyy HH:mm:ss") : "",
            shift: String(row["Shift"] || ""),
            notes: String(row["Notes"] || ""),
            quantity: Number(row["Quantity"] || 0),
            expectedDeliveryDate: prodInfo?.["Expected Delivery Date"] ? format(new Date(prodInfo["Expected Delivery Date"]), "dd/MM/yyyy") : "",
            priority: prodInfo?.["Priority"] || "",
            actualQuantity: 0,
            productRate: Number(prodInfo?.["product_rate"] || 0),
          }
        })
      const history = actualProductionRecords.map((productionRecord: any) => {
        const jcNo = productionRecord.jobCardNo
        const jobCard = (jobCardsData || []).find(
          (jc: any) =>
            normalizeKey(jc["JC-Job Card Number"]) === normalizeKey(jcNo) &&
            normalizeKey(jc["Firm Name"]) === normalizeKey(productionRecord.firmName) &&
            normalizeKey(jc["Delivery Order No."]) === normalizeKey(productionRecord.orderNo) &&
            normalizeKey(jc["Product Name"]) === normalizeKey(productionRecord.productName)
        ) || (jobCardsData || []).find(
          (jc: any) => normalizeKey(jc["JC-Job Card Number"]) === normalizeKey(jcNo)
        )
        const doNo = productionRecord.orderNo || jobCard?.["Delivery Order No."] || ""
        const prodInfo = findProductionInfoForJobCard(jobCard, doNo, productionRecord.productName)

        const jcStatus = String(jobCard?.["Status"] || productionRecord.status || "active").toLowerCase()
        const totalMade = jobCard
          ? getLiveTotalMade(jobCard["JC-Job Card Number"], jobCard["Firm Name"], Number(jobCard["Total Made"] || 0))
          : getLiveTotalMade(productionRecord.jobCardNo, productionRecord.firmName, Number(productionRecord.quantityFG || 0))
        const jcQty = Number(jobCard?.["Quantity"] || 0)
        let cancelQty = jobCard?.["Cancel Qty"] !== null && jobCard?.["Cancel Qty"] !== undefined ? Number(jobCard["Cancel Qty"]) : undefined
        if (cancelQty === undefined && jcStatus === "cancelled") {
          cancelQty = Math.max(0, jcQty - totalMade)
        }
        const cancelRemarks = String(jobCard?.["Cancel Remarks"] || "")

        return {
          _rowIndex: productionRecord.id,
          productionId: prodInfo?.id ?? "",
          timestamp: productionRecord.timestamp || "",
          jobCardNo: jcNo,
          deliveryOrderNo: doNo,
          actualQuantity: Number(productionRecord.quantityFG || 0),
          expectedDeliveryDate: prodInfo?.["Expected Delivery Date"] ? format(new Date(prodInfo["Expected Delivery Date"]), "dd/MM/yyyy") : "",
          priority: prodInfo?.["Priority"] || "",
          dateOfProduction: productionRecord.dateOfProduction || "",
          supervisorName: productionRecord.supervisorName || "",
          shift: jobCard?.["Shift"] || "",
          totalMade: totalMade > 0 ? totalMade : Number(productionRecord.quantityFG || 0),
          rawMaterials: productionRecord.rawMaterials as RawMaterial[],
          machineHours: String(productionRecord.machineHours || "-"),
          remarks: productionRecord.remarks || "",
          firmName: productionRecord.firmName || jobCard?.["Firm Name"] || "",
          partyName: jobCard?.["Party Name"] || prodInfo?.["Party Name"] || "",
          productName: productionRecord.productName || "",
          orderQuantity: Number(jobCard?.["Quantity"] || 0),
          quantity: Number(jobCard?.["Quantity"] || 0),
          // Planned = when the job card was created (it is due for production from then)
          plannedDate: jobCard?.["Timestamp"] ? format(new Date(jobCard["Timestamp"]), "dd/MM/yyyy HH:mm:ss") : "",
          notes: "",
          status: jcStatus,
          cancelQty: cancelQty !== undefined ? cancelQty : 0,
          cancelRemarks: cancelRemarks,
          productRate: Number(prodInfo?.["product_rate"] || 0),
        } as HistoryItem
      })

      // Include cancelled Job Cards that have 0 production entries in actualProductionRecords
      const actualJobCardNos = new Set(actualProductionRecords.map((r: any) => normalizeKey(r.jobCardNo)))
      const cancelledJobCardsWithoutProduction = (jobCardsData || [])
        .filter((jc: any) => isCancelledStatus(jc["Status"]) && !actualJobCardNos.has(normalizeKey(jc["JC-Job Card Number"])))
        .map((jc: any) => {
          const doNo = String(jc["Delivery Order No."] || "")
          const prodInfo = findProductionInfoForJobCard(jc, doNo, String(jc["Product Name"] || ""))
          const jcQty = Number(jc["Quantity"] || 0)
          const totalMade = Number(jc["Total Made"] || 0)
          const cancelQty = jc["Cancel Qty"] !== null && jc["Cancel Qty"] !== undefined ? Number(jc["Cancel Qty"]) : Math.max(0, jcQty - totalMade)
          return {
            _rowIndex: jc.id,
            productionId: prodInfo?.id ?? "",
            timestamp: jc["Timestamp"] ? format(new Date(jc["Timestamp"]), "dd/MM/yy HH:mm") : "",
            jobCardNo: String(jc["JC-Job Card Number"] || ""),
            deliveryOrderNo: doNo,
            actualQuantity: 0,
            expectedDeliveryDate: prodInfo?.["Expected Delivery Date"] ? format(new Date(prodInfo["Expected Delivery Date"]), "dd/MM/yyyy") : "",
            priority: prodInfo?.["Priority"] || "",
            dateOfProduction: jc["Date Of Production"] ? format(new Date(jc["Date Of Production"]), "dd/MM/yyyy") : "",
            supervisorName: String(jc["Supervisor Name"] || ""),
            shift: String(jc["Shift"] || ""),
            totalMade: totalMade,
            rawMaterials: [] as RawMaterial[],
            machineHours: "-",
            remarks: jc["Notes"] || "",
            firmName: String(jc["Firm Name"] || ""),
            partyName: String(jc["Party Name"] || prodInfo?.["Party Name"] || ""),
            productName: String(jc["Product Name"] || ""),
            orderQuantity: jcQty,
            quantity: jcQty,
            plannedDate: jc["Timestamp"] ? format(new Date(jc["Timestamp"]), "dd/MM/yyyy HH:mm:ss") : "",
            notes: String(jc["Notes"] || ""),
            status: "cancelled",
            cancelQty: cancelQty,
            cancelRemarks: String(jc["Cancel Remarks"] || ""),
            productRate: Number(prodInfo?.["product_rate"] || 0),
            isCancelledPlaceholder: true,
          } as HistoryItem
        })

      // Filter by Firm
      const filterByFirm = (data: any[]) => filterDataByFirm(data, user, (item) => String(item.firmName || ""));

      setPendingProductions(filterByFirm(pending))
      setHistoryProductions(filterByFirm([...history, ...cancelledJobCardsWithoutProduction]).sort((a, b) => b._rowIndex - a._rowIndex))

      // 4. Process Master + KYC Materials + build price map
      const priceMap: Record<string, number> = {}
      ;(kycData || []).forEach((m: any) => {
        const name = String(m["Product name"] || "").trim()
        if (name) priceMap[name] = Number(m["Price"] || 0)
      })
      setKycPriceMap(priceMap)

      const rawMaterialsSet = new Set<string>()
      // First populate from Supabase master table "Name Of Raw Material" column
      ;(masterData || []).forEach((m: any) => {
        const matName = String(
          m["Name Of Raw Material"] || m["Raw Material Name"] || m["Material Name"] || m["Product name"] || ""
        ).trim()
        if (matName) rawMaterialsSet.add(matName)
      })

      // Also include kyc table materials
      Object.keys(priceMap).forEach((name) => rawMaterialsSet.add(name))

      const materials = Array.from(rawMaterialsSet).sort()
      setMaterialsList(materials)

      // 5. Process Compositions (with cost fields)
      const processedCompositions = (costingData || []).map((row: any) => {
        const compositionMaterials = []
        for (let i = 1; i <= 20; i++) {
          const name = row[`RM${i}`]
          const percentage = row[`QTY${i}`]
          if (name && String(name).trim() !== "") {
            compositionMaterials.push({
              name: String(name).trim(),
              percentage: Number(percentage || 0)
            })
          }
        }
        return {
          id: row.id,
          compositionNo: row["Composition No."],
          orderNo: row["Order No."] ? String(row["Order No."]).trim() : "",
          productName: row["product name"] ? String(row["product name"]).trim() : "",
          materials: compositionMaterials,
          variableCost: Number(row["VARIABLE COST"] || 0),
          manufacturingCost: Number(row["Manufacturing Cost"] || 0),
          sellingPrice: Number(row["SELLING PRICE"] || 0),
        }
      })
      setCompositions(processedCompositions)

    } catch (err: any) {
      console.error("Error in loadAllData:", err)
      setError(`Failed to load data. Error: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }, [user?.firm, user?.role])

  useEffect(() => {
    loadAllData()
  }, [loadAllData])

  const uniqueFirmsForFilter = useMemo(() => {
    const firms = new Set<string>()
    pendingProductions.forEach((item) => {
      if (item.firmName) firms.add(item.firmName)
    })
    historyProductions.forEach((item) => {
      if (item.firmName) firms.add(item.firmName)
    })
    return Array.from(firms).sort()
  }, [pendingProductions, historyProductions])

  const filteredPending = useMemo(() => {
    let data = pendingProductions
    if (firmFilter.length > 0) {
      data = data.filter((item) => firmFilter.includes(String(item.firmName || "")))
    }
    return data.filter((item) => {
      // 1. Search Query filter
      const matchesSearch = searchQuery.trim() === "" || [
        item.jobCardNo,
        item.partyName,
        item.productName,
        item.deliveryOrderNo,
        item.supervisorName,
        item.firmName
      ].some(val => String(val || "").toLowerCase().includes(searchQuery.toLowerCase().trim()))

      // 2. Date Range filter (on dateOfProduction)
      let matchesDate = true
      if (fromDate || toDate) {
        if (item.dateOfProduction) {
          const itemDate = parseDDMMYYYY(item.dateOfProduction)
          if (itemDate) {
            if (fromDate) {
              const from = new Date(fromDate)
              from.setHours(0, 0, 0, 0)
              if (itemDate < from) matchesDate = false
            }
            if (toDate) {
              const to = new Date(toDate)
              to.setHours(23, 59, 59, 999)
              if (itemDate > to) matchesDate = false
            }
          } else {
            matchesDate = false
          }
        } else {
          matchesDate = false
        }
      }

      return matchesSearch && matchesDate
    })
  }, [pendingProductions, searchQuery, fromDate, toDate, firmFilter])

  const filteredHistory = useMemo(() => {
    let data = historyProductions
    if (firmFilter.length > 0) {
      data = data.filter((item) => firmFilter.includes(String(item.firmName || "")))
    }
    return data.filter((item) => {
      // 1. Search Query filter
      const matchesSearch = searchQuery.trim() === "" || [
        item.jobCardNo,
        item.partyName,
        item.productName,
        item.deliveryOrderNo,
        item.supervisorName,
        item.firmName,
        item.status,
        item.cancelRemarks,
        item.remarks
      ].some(val => String(val || "").toLowerCase().includes(searchQuery.toLowerCase().trim()))

      // 2. Date Range filter (on dateOfProduction)
      let matchesDate = true
      if (fromDate || toDate) {
        if (item.dateOfProduction) {
          const itemDate = parseDDMMYYYY(item.dateOfProduction)
          if (itemDate) {
            if (fromDate) {
              const from = new Date(fromDate)
              from.setHours(0, 0, 0, 0)
              if (itemDate < from) matchesDate = false
            }
            if (toDate) {
              const to = new Date(toDate)
              to.setHours(23, 59, 59, 999)
              if (itemDate > to) matchesDate = false
            }
          } else {
            matchesDate = false
          }
        } else {
          matchesDate = false
        }
      }

      return matchesSearch && matchesDate
    })
  }, [historyProductions, searchQuery, fromDate, toDate, firmFilter])

  const pendingTotalMadeQty = useMemo(
    () => filteredPending.reduce((total, item) => total + (Number(item.totalMade) || 0), 0),
    [filteredPending]
  )

  const historyTotalMadeQty = useMemo(
    () => filteredHistory.reduce((total, item) => total + (Number(item.actualQuantity) || 0), 0),
    [filteredHistory]
  )

  const uniqueProducts = useMemo(() => {
    const products = new Set<string>()
    historyProductions.forEach(p => {
      if (!p.isCancelledPlaceholder && p.productName) products.add(p.productName.trim())
    })
    return Array.from(products).sort()
  }, [historyProductions])

  const uniqueMaterials = useMemo(() => {
    const mats = new Set<string>()
    historyProductions.forEach(p => {
      if (!p.isCancelledPlaceholder) {
        p.rawMaterials.forEach(rm => {
          if (rm.name && rm.name.trim() !== "" && Number(rm.quantity) > 0) mats.add(rm.name.trim())
        })
      }
    })
    return Array.from(mats).sort()
  }, [historyProductions])

  const uniqueFirms = useMemo(() => {
    const firms = new Set<string>()
    historyProductions.forEach(p => {
      if (!p.isCancelledPlaceholder && p.firmName) firms.add(p.firmName.trim())
    })
    return Array.from(firms).sort()
  }, [historyProductions])

  const materialSummaryData = useMemo(() => {
    if (!summaryStartDate && !summaryEndDate && !summaryMaterial && !summaryProduct) {
      return { totalQty: 0, matchingRuns: [] }
    }

    let totalQty = 0
    const matchingRuns: any[] = []

    let data = historyProductions
    if (firmFilter.length > 0) {
      data = data.filter((item) => firmFilter.includes(String(item.firmName || "")))
    }

    data.forEach((run) => {
      if (run.isCancelledPlaceholder) return



      if (run.dateOfProduction) {
        const itemDate = parseDDMMYYYY(run.dateOfProduction)
        if (itemDate) {
          if (summaryStartDate) {
            const start = new Date(summaryStartDate)
            start.setHours(0, 0, 0, 0)
            if (itemDate < start) return
          }
          if (summaryEndDate) {
            const end = new Date(summaryEndDate)
            end.setHours(23, 59, 59, 999)
            if (itemDate > end) return
          }
        } else {
          return
        }
      } else {
        return
      }

      if (summaryProduct && summaryProduct !== "all") {
        if (normalizeKey(run.productName) !== normalizeKey(summaryProduct)) {
          return
        }
      }

      let materialQtyFound = 0
      let hasMaterial = false

      if (summaryMaterial && summaryMaterial !== "all") {
        const targetMatNormalized = normalizeKey(summaryMaterial)
        const matchedMat = run.rawMaterials.find(rm => normalizeKey(rm.name) === targetMatNormalized)
        if (matchedMat) {
          materialQtyFound = Number(matchedMat.quantity) || 0
          hasMaterial = true
        }
      } else {
        run.rawMaterials.forEach(rm => {
          materialQtyFound += Number(rm.quantity) || 0
        })
        hasMaterial = run.rawMaterials.length > 0
      }

      if (hasMaterial) {
        totalQty += materialQtyFound
        matchingRuns.push({
          ...run,
          specificMaterialQty: materialQtyFound
        })
      }
    })

    return { totalQty, matchingRuns }
  }, [historyProductions, summaryStartDate, summaryEndDate, summaryProduct, summaryMaterial, firmFilter])

  const summaryFGQty = useMemo(() => {
    return materialSummaryData.matchingRuns.reduce((sum, run) => sum + (Number(run.actualQuantity) || 0), 0)
  }, [materialSummaryData])

  // Breakdown: group by productName → sum actualQuantity
  const fgBreakdown = useMemo(() => {
    const map = new Map<string, number>()
    materialSummaryData.matchingRuns.forEach((run) => {
      const key = String(run.productName || "").trim() || "Unknown"
      map.set(key, (map.get(key) || 0) + (Number(run.actualQuantity) || 0))
    })
    return Array.from(map.entries()).map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty)
  }, [materialSummaryData])

  // Breakdown: group by material name → sum quantity (respects summaryMaterial filter)
  const rmBreakdown = useMemo(() => {
    const map = new Map<string, number>()
    materialSummaryData.matchingRuns.forEach((run) => {
      run.rawMaterials.forEach((rm: any) => {
        const matName = String(rm.name || "").trim() || "Unknown"
        if (summaryMaterial && summaryMaterial !== "all") {
          if (normalizeKey(matName) !== normalizeKey(summaryMaterial)) return
        }
        map.set(matName, (map.get(matName) || 0) + (Number(rm.quantity) || 0))
      })
    })
    return Array.from(map.entries()).map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty)
  }, [materialSummaryData, summaryMaterial])

  const handleOpenDialog = (jobCard: ProductionItem) => {
    setSelectedJobCard(jobCard)
    const parsedProductionDate = jobCard.dateOfProduction
      ? format(new Date(jobCard.dateOfProduction.split('/').reverse().join('-')), "yyyy-MM-dd")
      : format(new Date(), "yyyy-MM-dd")
    setFormData({ ...initialFormData, productionDate: parsedProductionDate })
    setFormErrors({})
    setIsDialogOpen(true)
  }

  const handleRemoveMaterial = (index: number) => {
    setFormData((prev) => ({ ...prev, rawMaterials: prev.rawMaterials.filter((_, i) => i !== index) }))
  }

  const findMatchingComposition = (orderNo?: string, productName?: string) => {
    const normalizedOrderNo = normalizeKey(orderNo)
    const normalizedProductName = normalizeKey(productName)
    const matchingOrderRows = compositions.filter((c) => normalizeKey(c.orderNo) === normalizedOrderNo)
    return matchingOrderRows.find(
      (c) => normalizeKey(c.orderNo) === normalizedOrderNo && normalizeKey(c.productName) === normalizedProductName
    ) || compositions.find(
      (c) => normalizeKey(c.productName) === normalizedProductName
    ) || (matchingOrderRows.length === 1 ? matchingOrderRows[0] : undefined)
  }

  const validateForm = () => {
    const errors: Record<string, string> = {}
    if (!formData.quantityFG || Number(formData.quantityFG) <= 0)
      errors.quantityFG = "Valid Finished Goods quantity is required."
    if (formData.rawMaterials.length === 0) errors.rawMaterials = "At least one raw material is required."
    if (!formData.machineRunningHour || String(formData.machineRunningHour).trim() === "" || isNaN(Number(formData.machineRunningHour)) || Number(formData.machineRunningHour) <= 0) {
      errors.machineRunningHour = "Valid Machine Running Hour is required."
    }
    setFormErrors(errors)
    return Object.keys(errors).length === 0
  }
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateForm()) return

    if (!selectedJobCard || !selectedJobCard.jobCardNo) {
      alert("Error: Missing job card details. Please refresh.")
      return
    }

    setIsSubmitting(true)
    try {
      // 1. Get last serial number
      const { data: lastLog, error: logErr } = await supabase
        .from(ACTUAL_PRODUCTION_TABLE)
        .select("Serial Number")
        .order("id", { ascending: false })
        .limit(1)

      if (logErr) throw logErr
      const lastSerialNumber = Number((lastLog as any)?.[0]?.["Serial Number"] || 0)
      const newSerialNumber = lastSerialNumber + 1

      // 2. Compute cost & profit fields
      const fgQtyNum = Number(formData.quantityFG) || 0
      const currentOrderNo = selectedJobCard.deliveryOrderNo?.trim()
      const matchedComp = findMatchingComposition(currentOrderNo, selectedJobCard.productName)

      const expectedRMCost = (matchedComp?.materials || []).reduce((sum, m) => {
        return sum + (fgQtyNum * (m.percentage / 100) * (kycPriceMap[m.name] || 0))
      }, 0)
      const actualRMCost = formData.rawMaterials.reduce((sum, rm) => {
        return sum + ((Number(rm.quantity) || 0) * (kycPriceMap[rm.name] || 0))
      }, 0)
      const mfgCostTotal = (matchedComp?.manufacturingCost || 0) * fgQtyNum
      const sellingPriceTotal = (selectedJobCard.productRate || 0) * fgQtyNum
      const expectedProfit = sellingPriceTotal - (expectedRMCost + mfgCostTotal)
      const actualProfit   = sellingPriceTotal - (actualRMCost  + mfgCostTotal)
      const profitVariance = actualProfit - expectedProfit

      // 3. Prepare actual production record
      const productionRecord: any = {
        "Timestamp": new Date().toISOString(),
        "Job Card No.": selectedJobCard.jobCardNo,
        "FIRM Name": selectedJobCard.firmName,
        "Date Of Production": formData.productionDate || format(new Date(), "yyyy-MM-dd"),
        "Name Of Supervisor": selectedJobCard.supervisorName,
        "Product Name": selectedJobCard.productName,
        "Quantity Of FG": fgQtyNum,
        "Party Name": selectedJobCard.partyName,
        "Serial Number": String(newSerialNumber),
        "Machine Running hour": Number(formData.machineRunningHour) || 0,
        "Remarks1": formData.remarks || "",
        "Order No.": selectedJobCard.deliveryOrderNo,
        "Planned1": format(new Date(), "yyyy-MM-dd"),
        // Costing unlocks in parallel with Lab Test 1, not after Lab Test 2 anymore.
        "Planned8": format(new Date(), "yyyy-MM-dd"),
        // Cost & profit fields (requires DB columns – see SQL migration)
        "expected_cost": expectedRMCost,
        "actual_cost": actualRMCost,
        "manufacturing_cost_used": mfgCostTotal,
        "selling_price_total": sellingPriceTotal,
        "expected_profit": expectedProfit,
        "actual_profit": actualProfit,
        "profit_variance": profitVariance,
      }

      // Add raw materials (up to 20)
      for (let i = 0; i < 20; i++) {
        if (formData.rawMaterials[i]) {
          productionRecord[`Raw Material Name ${i + 1}`] = formData.rawMaterials[i].name
          productionRecord[`Quantity Of Raw Material ${i + 1}`] = Number(formData.rawMaterials[i].quantity)
        }
      }

      // 3. Insert log
      const { error: insertErr } = await supabase
        .from(ACTUAL_PRODUCTION_TABLE)
        .insert([productionRecord])

      if (insertErr) throw insertErr

      // 4. Update Job Card status to move it to history if fully produced
      const newTotalMade = (selectedJobCard.totalMade || 0) + Number(formData.quantityFG)
      const isFullyProduced = newTotalMade >= (selectedJobCard.quantity || 0)

      const updatePayload: any = {
        "Total Made": newTotalMade,
        "Actual 1": isFullyProduced ? new Date().toISOString() : null,
        "Planned 2": isFullyProduced ? format(new Date(), "yyyy-MM-dd") : null,
        "Time Delay 1": isFullyProduced ? 1 : null
      }

      const { error: updateJCErr } = await supabase
        .from(JOBCARDS_TABLE)
        .update(updatePayload)
        .eq("id", selectedJobCard._rowIndex)

      if (updateJCErr) throw updateJCErr

      // 5. Update Production table (Total Done)
      const { data: currentProdRows } = await supabase
        .from(PRODUCTION_TABLE)
        .select("*")
        .eq('"Delivery Order No."', selectedJobCard.deliveryOrderNo)

      const currentProd = (currentProdRows || []).find(
        (row: any) => normalizeKey(row["Product Name"]) === normalizeKey(selectedJobCard.productName)
      ) || ((currentProdRows || []).length === 1 ? (currentProdRows as any[])[0] : null)
      
      const newTotalDone = Number((currentProd as any)?.["Actual Production Done"] || 0) + Number(formData.quantityFG)
      
      if ((currentProd as any)?.id) {
        await supabase
          .from(PRODUCTION_TABLE)
          .update({ "Actual Production Done": newTotalDone })
          .eq("id", (currentProd as any).id)
      }

      alert("Production data saved successfully!")
      setIsDialogOpen(false)
      await loadAllData()
    } catch (err: any) {
      console.error(err)
      setError(err.message)
      alert(`Error: ${err.message}`)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleExportCSV = () => {
    if (activeTab === "rm-summary") {
      if (rmBreakdown.length === 0 && fgBreakdown.length === 0 && materialSummaryData.matchingRuns.length === 0) {
        alert("Export karne ke liye pehle date range ya filter select karein.")
        return
      }

      const wb = XLSX.utils.book_new()

      // ── Sheet 1: Summary (cards breakdown) ──
      const summaryRows: any[][] = []
      
      // Header row 1
      summaryRows.push([
        "RAW MATERIAL CONSUMPTION BREAKDOWN", 
        "", 
        "", 
        "FINISHED GOOD TOTAL QTY BREAKDOWN"
      ])
      
      // Header row 2
      summaryRows.push([
        "Raw Material Name", 
        "Total Qty Consumed", 
        "", 
        "Finished Good Name", 
        "Total Actual Qty"
      ])
      
      // Data rows mapped side-by-side
      const maxLength = Math.max(rmBreakdown.length, fgBreakdown.length)
      for (let i = 0; i < maxLength; i++) {
        const rm = rmBreakdown[i]
        const fg = fgBreakdown[i]
        summaryRows.push([
          rm ? rm.name : "",
          rm ? rm.qty : "",
          "", // Column C spacing
          fg ? fg.name : "",
          fg ? fg.qty : ""
        ])
      }

      const ws1 = XLSX.utils.aoa_to_sheet(summaryRows)
      // Column widths setting for all columns
      ws1["!cols"] = [
        { wch: 35 }, // A: RM Name
        { wch: 20 }, // B: RM Qty
        { wch: 5 },  // C: Spacer
        { wch: 35 }, // D: FG Name
        { wch: 20 }  // E: FG Qty
      ]
      XLSX.utils.book_append_sheet(wb, ws1, "Summary")

      // ── Sheet 2: Details (matching runs table) ──
      const tableHeaders = visibleHistoryColumnsMeta.map(col => col.header)
      const tableRows = materialSummaryData.matchingRuns.map(item =>
        visibleHistoryColumnsMeta.map(col => {
          const val = item[col.dataKey as keyof typeof item]
          if (val === null || val === undefined) return ""
          if (col.dataKey === "rawMaterials" && Array.isArray(val)) {
            return val.map((rm: RawMaterial) => `${rm.name}: ${rm.quantity}`).join("; ")
          }
          if (col.dataKey === "machineHours") return formatMachineHours(val)
          return String(val)
        })
      )

      const ws2 = XLSX.utils.aoa_to_sheet([tableHeaders, ...tableRows])
      ws2["!cols"] = tableHeaders.map(() => ({ wch: 20 }))
      XLSX.utils.book_append_sheet(wb, ws2, "Details")

      XLSX.writeFile(wb, `rm_summary_${format(new Date(), "yyyy-MM-dd")}.xlsx`)
      return
    }

    let dataToExport: any[] = []
    let columnsToExport: ColumnMeta[] = []

    if (activeTab === "pending") {
      dataToExport = filteredPending
      columnsToExport = visiblePendingColumnsMeta
    } else if (activeTab === "history") {
      dataToExport = filteredHistory
      columnsToExport = visibleHistoryColumnsMeta
    }

    if (dataToExport.length === 0) {
      alert("Export karne ke liye koi data nahi hai.")
      return
    }

    const headers = columnsToExport.map(col => `"${col.header.replace(/"/g, '""')}"`).join(",")
    const rows = dataToExport.map(item => {
      return columnsToExport.map(col => {
        const val = item[col.dataKey as keyof typeof item]
        let strVal = ""
        if (val !== null && val !== undefined) {
          if (col.dataKey === "status") {
            strVal = item.status === "cancelled" && (item.totalMade || 0) > 0
              ? `Partially Cancelled (${item.totalMade} made)`
              : item.status === "cancelled"
                ? "Cancelled"
                : (item.status === "active" ? "Active" : "Completed")
          } else if (col.dataKey === "rawMaterials" && Array.isArray(val)) {
            strVal = val.map((rm: RawMaterial) => `${rm.name}: ${rm.quantity}`).join("; ")
          } else if (col.dataKey === "machineHours") {
            strVal = formatMachineHours(val)
          } else {
            strVal = String(val)
          }
        }
        return `"${strVal.replace(/"/g, '""')}"`
      }).join(",")
    })

    const csvContent = "\uFEFF" + [headers, ...rows].join("\n")
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.setAttribute("href", url)
    link.setAttribute("download", `${activeTab}_production_${format(new Date(), "yyyy-MM-dd")}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const ColumnToggler = ({ tab, columnsMeta }: { tab: string; columnsMeta: ColumnMeta[] }) => (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 text-xs bg-transparent ml-auto">
          <Settings className="mr-1.5 h-3.5 w-3.5" />
          View Columns
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[220px] p-3">
        <div className="grid gap-2">
          <p className="text-sm font-medium">Toggle Columns</p>
          <div className="flex items-center justify-between mt-1 mb-2">
            <Button
              variant="link"
              size="sm"
              className="p-0 h-auto text-xs"
              onClick={() => handleSelectAllColumns(tab, columnsMeta, true)}
            >
              Select All
            </Button>
            <span className="text-gray-300 mx-1">|</span>
            <Button
              variant="link"
              size="sm"
              className="p-0 h-auto text-xs"
              onClick={() => handleSelectAllColumns(tab, columnsMeta, false)}
            >
              Deselect All
            </Button>
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {columnsMeta
              .filter((col) => col.toggleable)
              .map((col) => (
                <div key={`toggle-${tab}-${col.dataKey}`} className="flex items-center space-x-2">
                  <Checkbox
                    id={`toggle-${tab}-${col.dataKey}`}
                    checked={
                      tab === "pending" ? !!visiblePendingColumns[col.dataKey] : !!visibleHistoryColumns[col.dataKey]
                    }
                    onCheckedChange={(checked: boolean) => handleToggleColumn(tab, col.dataKey, Boolean(checked))}
                  />
                  <Label htmlFor={`toggle-${tab}-${col.dataKey}`} className="text-xs font-normal cursor-pointer">
                    {col.header}
                  </Label>
                </div>
              ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )

  const handleToggleColumn = (tab: string, dataKey: string, checked: boolean) => {
    const setter = tab === "pending" ? setVisiblePendingColumns : setVisibleHistoryColumns
    setter((prev) => ({ ...prev, [dataKey]: checked }))
  }

  const handleSelectAllColumns = (tab: string, columnsMeta: ColumnMeta[], checked: boolean) => {
    const newVisibility: Record<string, boolean> = {}
    columnsMeta.forEach((col) => {
      if (col.toggleable) newVisibility[col.dataKey] = checked
    })
    const setter = tab === "pending" ? setVisiblePendingColumns : setVisibleHistoryColumns
    setter((prev) => ({ ...prev, ...newVisibility }))
  }

  const visiblePendingColumnsMeta = useMemo(
    () => PENDING_COLUMNS_META.filter((col) => visiblePendingColumns[col.dataKey]),
    [visiblePendingColumns],
  )

  const visibleHistoryColumnsMeta = useMemo(
    () => HISTORY_COLUMNS_META.filter((col) => visibleHistoryColumns[col.dataKey]),
    [visibleHistoryColumns],
  )

  const renderRawMaterials = (item: HistoryItem) => {
    const materials = item.rawMaterials
    if (!materials || materials.length === 0) {
      return "-";
    }
  
    return (
      <Button
        variant="outline"
        size="sm"
        className="h-7 text-xs bg-transparent"
        onClick={(e) => {
          e.stopPropagation();
          setViewingMaterials({ rowId: item._rowIndex, materials });
          setEditedViewingMaterials(materials.map((material) => ({ ...material })));
        }}
      >
        <Eye className="h-3.5 w-3.5 mr-1.5" />
        View ({materials.length})
      </Button>
    );
  };

  const handleSaveViewingMaterials = async () => {
    if (!viewingMaterials || !isAdmin) return
    setIsSubmitting(true)
    try {
      const updatePayload: Record<string, any> = {}
      for (let i = 0; i < 20; i++) {
        const material = editedViewingMaterials[i]
        updatePayload[`Raw Material Name ${i + 1}`] = material?.name ? String(material.name).trim() : null
        updatePayload[`Quantity Of Raw Material ${i + 1}`] = material?.quantity === "" || material?.quantity === undefined
          ? null
          : Number(material.quantity) || 0
      }

      const { error: updateError } = await supabase
        .from(ACTUAL_PRODUCTION_TABLE)
        .update(updatePayload)
        .eq("id", viewingMaterials.rowId)

      if (updateError) throw updateError

      setViewingMaterials(null)
      setEditedViewingMaterials([])
      await loadAllData()
    } catch (err: any) {
      setError(err.message)
      alert(`Error: ${err.message}`)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleOpenCancelJcFromPending = (item: ProductionItem) => {
    setSelectedJobCard(item)
    setCancelJcRemarks("")
    const pendingVal = (item.quantity || 0) - (item.totalMade || 0)
    setCancelJcQty(String(Number(pendingVal.toFixed(4))))
    setIsCancelJcDialogOpen(true)
  }

  const handleCancelJcSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedJobCard) return
    if (!cancelJcQty || Number(cancelJcQty) <= 0) {
      alert("Please enter a valid cancel quantity")
      return
    }
    if (!cancelJcRemarks.trim()) {
      alert("Please enter reason for cancellation")
      return
    }

    setIsSubmitting(true)
    try {
      const currentNotes = selectedJobCard.notes || ""
      const updatedNotes = currentNotes 
        ? `${currentNotes}\nCancelled: ${cancelJcRemarks} (Qty: ${cancelJcQty})` 
        : `Cancelled: ${cancelJcRemarks} (Qty: ${cancelJcQty})`

      const { error } = await supabase
        .from(JOBCARDS_TABLE)
        .update({
          Status: "cancelled",
          Notes: updatedNotes,
          "Cancel Qty": Number(cancelJcQty),
          "Cancel Remarks": cancelJcRemarks
        })
        .eq("id", selectedJobCard._rowIndex)

      if (error) throw error

      alert(`Job Card ${selectedJobCard.jobCardNo} cancelled successfully!`)
      setIsCancelJcDialogOpen(false)
      setIsDialogOpen(false)
      await loadAllData()
    } catch (err: any) {
      console.error("Cancel job card error:", err)
      alert(`Error: ${err.message}`)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (loading)
    return (
      <div className="flex justify-center items-center h-screen">
        <Loader2 className="h-12 w-12 animate-spin text-olive-600" />
        <p className="ml-4 text-lg">Loading Production Data...</p>
      </div>
    )

  if (error)
    return (
      <div className="p-8 text-center text-red-600 bg-red-50 rounded-md">
        <AlertTriangle className="h-12 w-12 mx-auto mb-4" />
        <p className="text-lg font-semibold">Error Loading Data</p>
        <p className="text-sm">{error}</p>
        <Button onClick={loadAllData} className="mt-4">
          Retry
        </Button>
      </div>
    )

  return (
    <div className="p-6 space-y-6 bg-slate-50 min-h-screen max-w-full overflow-x-hidden">
      <Toaster />

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Factory className="h-6 w-6 text-olive-600" />
            Production
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">Log production details for ready job cards.</p>
        </div>
      </div>
      <Card className="border-none shadow-sm bg-white">
        <CardContent className="p-2 sm:p-4 lg:p-6">
          {/* Filters Bar */}
          <div className="bg-slate-50/50 p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row flex-wrap gap-4 items-end mb-6">
            <div className="space-y-1.5 w-full sm:w-[200px]">
              <Label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Firm Name</Label>
              
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="h-10 rounded-xl border-gray-200 justify-between font-normal text-muted-foreground hover:bg-transparent min-w-[140px]">
                      {firmFilter.length === 0 ? "All Firms" : `${firmFilter.length} Firm${firmFilter.length > 1 ? 's' : ''} Selected`}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="w-56 rounded-xl">
                    <DropdownMenuLabel>Filter by Firm</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {uniqueFirmsForFilter.map((firm) => (
                      <DropdownMenuCheckboxItem
                        key={firm}
                        checked={firmFilter.includes(firm)}
                        onCheckedChange={(checked: boolean) => {
                          if (checked) {
                            setFirmFilter([...firmFilter, firm])
                          } else {
                            setFirmFilter(firmFilter.filter((f) => f !== firm))
                          }
                        }}
                      >
                        {firm}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>

            </div>

            <div className="space-y-1.5 flex-1 min-w-[200px]">
              <Label htmlFor="search" className="text-xs font-bold text-slate-600 uppercase tracking-wider">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  id="search"
                  placeholder="Search JC, DO, Product..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 h-10 rounded-xl border-slate-200 bg-white focus:ring-olive-500/20"
                />
              </div>
            </div>

            <div className="space-y-1.5 w-full sm:w-[150px]">
              <Label htmlFor="fromDate" className="text-xs font-bold text-slate-600 uppercase tracking-wider">From Date</Label>
              <Input
                id="fromDate"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-10 rounded-xl border-slate-200 bg-white focus:ring-olive-500/20"
              />
            </div>

            <div className="space-y-1.5 w-full sm:w-[150px]">
              <Label htmlFor="toDate" className="text-xs font-bold text-slate-600 uppercase tracking-wider">To Date</Label>
              <Input
                id="toDate"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-10 rounded-xl border-slate-200 bg-white focus:ring-olive-500/20"
              />
            </div>

            <div className="w-full sm:w-auto">
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  setSearchQuery("")
                  setFirmFilter([])
                  setFromDate("")
                  setToDate("")
                }}
                className="h-10 px-4 rounded-xl border-slate-200 hover:bg-slate-50 font-semibold text-sm w-full bg-white whitespace-nowrap"
                disabled={!searchQuery && firmFilter.length === 0 && !fromDate && !toDate}
              >
                Clear Filters
              </Button>
            </div>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
              <TabsList className="grid w-full sm:w-[600px] grid-cols-3 p-1 bg-slate-100 rounded-xl">
                <TabsTrigger value="pending" className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-olive-700 data-[state=active]:shadow-sm transition-all">
                  <Factory className="h-4 w-4 mr-2" /> Pending
                  <Badge variant="secondary" className="ml-1.5 px-1.5 py-0.5 text-xs">
                    {searchQuery || firmFilter.length > 0 || fromDate || toDate ? `${filteredPending.length} / ${pendingProductions.length}` : pendingProductions.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="history" className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-olive-700 data-[state=active]:shadow-sm transition-all">
                  <History className="h-4 w-4 mr-2" /> History
                  <Badge variant="secondary" className="ml-1.5 px-1.5 py-0.5 text-xs">
                    {searchQuery || firmFilter.length > 0 || fromDate || toDate ? `${filteredHistory.length} / ${historyProductions.length}` : historyProductions.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="rm-summary" className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-olive-700 data-[state=active]:shadow-sm transition-all">
                  <Search className="h-4 w-4 mr-2" /> RM Summary
                  <Badge variant="secondary" className="ml-1.5 px-1.5 py-0.5 text-xs">
                    {materialSummaryData.matchingRuns.length}
                  </Badge>
                </TabsTrigger>
              </TabsList>
              <div className="text-sm font-semibold text-slate-700 sm:text-right">
                Total Made Qty:{" "}
                <span className="text-olive-700">
                  {(activeTab === "pending"
                    ? pendingTotalMadeQty
                    : activeTab === "history"
                      ? historyTotalMadeQty
                      : summaryFGQty
                  ).toLocaleString()}
                </span>
              </div>
            </div>

            <TabsContent value="pending" className="mt-0">
              <Card className="shadow-sm border-border">
                <CardHeader className="py-2 px-3 bg-olive-50/70 rounded-t-lg flex flex-row items-center justify-between">
                  <CardTitle className="text-base font-semibold">Pending Items</CardTitle>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs bg-white border-slate-200 hover:bg-slate-50 font-semibold"
                      onClick={handleExportCSV}
                    >
                      Export CSV
                    </Button>
                    <ColumnToggler tab="pending" columnsMeta={PENDING_COLUMNS_META} />
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {visiblePendingColumnsMeta.map((col) => (
                            <TableHead key={col.dataKey}>{col.header}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredPending.length > 0 ? (
                          filteredPending.map((jobCard) => (
                            <TableRow key={jobCard._rowIndex} className="hover:bg-olive-50/50 transition-colors">
                              {visiblePendingColumnsMeta.map((col) => (
                                <TableCell key={col.dataKey} className="whitespace-nowrap text-sm py-2 px-3">
                                  {col.dataKey === "actionColumn" ? (
                                    <Button
                                      size="sm"
                                      onClick={() => handleOpenDialog(jobCard)}
                                      className="bg-olive-600 text-white hover:bg-olive-700"
                                    >
                                      <Factory className="mr-2 h-4 w-4" />
                                      Log
                                    </Button>
                                  ) : (
                                    (jobCard as any)[col.dataKey] || "-"
                                  )}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))
                        ) : (
                          <TableRow>
                            <TableCell colSpan={visiblePendingColumnsMeta.length} className="h-24 text-center">
                              No pending items found.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="history" className="mt-0">
              <Card className="shadow-sm border-border">
                <CardHeader className="py-2 px-3 bg-olive-50/70 rounded-t-lg flex flex-row items-center justify-between">
                  <CardTitle className="text-base font-semibold">Production History</CardTitle>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs bg-white border-slate-200 hover:bg-slate-50 font-semibold"
                      onClick={handleExportCSV}
                    >
                      Export CSV
                    </Button>
                    <ColumnToggler tab="history" columnsMeta={HISTORY_COLUMNS_META} />
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {visibleHistoryColumnsMeta.map((col) => (
                            <TableHead key={col.dataKey}>{col.header}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredHistory.length > 0 ? (
                          filteredHistory.map((item) => (
                            // _rowIndex is an actual_production id for real entries but a jobcards id
                            // for cancelled placeholders, so the two can collide; prefix by source.
                            <TableRow key={`${item.isCancelledPlaceholder ? "jc" : "ap"}-${item._rowIndex}`} className="hover:bg-olive-50/50 transition-colors">
                              {visibleHistoryColumnsMeta.map((col) => (
                                <TableCell key={col.dataKey} className="whitespace-nowrap text-sm py-2 px-3">
                                  {col.dataKey === "status" ? (
                                    <Badge variant={item.status === 'cancelled' ? 'destructive' : 'default'} className="text-xs">
                                      {item.status === 'cancelled' && (item.totalMade || 0) > 0
                                        ? `Partially Cancelled (${item.totalMade} made)`
                                        : item.status === 'cancelled'
                                          ? 'Cancelled'
                                          : (item.status === 'active' ? 'Active' : 'Completed')}
                                    </Badge>
                                  ) : col.dataKey === "rawMaterials" ? (
                                    renderRawMaterials(item)
                                  ) : col.dataKey === "machineHours" ? (
                                    formatMachineHours((item as any)[col.dataKey])
                                  ) : (
                                    (item as any)[col.dataKey] !== undefined && (item as any)[col.dataKey] !== null && (item as any)[col.dataKey] !== ""
                                      ? (item as any)[col.dataKey]
                                      : "-"
                                  )}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))
                        ) : (
                          <TableRow>
                            <TableCell colSpan={visibleHistoryColumnsMeta.length} className="h-24 text-center">
                              No history found.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="rm-summary" className="mt-0">
              <Card className="shadow-sm border-border bg-white rounded-xl">
                <CardHeader className="py-3 px-4 bg-olive-50/70 rounded-t-lg border-b border-slate-100 flex flex-row items-center justify-between gap-4">
                  <div>
                    <CardTitle className="text-base font-semibold text-slate-800">Raw Material & Finished Goods Summary</CardTitle>
                    <CardDescription className="text-xs text-slate-500 mt-0.5">Calculate total consumption of raw materials or production of finished goods within a date range.</CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs bg-white border-slate-200 hover:bg-slate-50 font-semibold"
                      onClick={handleExportCSV}
                    >
                      Export CSV
                    </Button>
                    <ColumnToggler tab="history" columnsMeta={HISTORY_COLUMNS_META} />
                  </div>
                </CardHeader>
                <CardContent className="p-6 space-y-6">
                  {/* Filters inside tab */}
                  <div className={`bg-slate-50/50 p-4 rounded-xl border border-slate-200 shadow-inner grid grid-cols-1 ${isAdmin ? 'md:grid-cols-4' : 'md:grid-cols-3'} gap-4 items-end`}>
                    <div className="space-y-1.5">
                      <Label htmlFor="sumFromDate" className="text-xs font-bold text-slate-600 uppercase tracking-wider">Start Date</Label>
                      <Input
                        id="sumFromDate"
                        type="date"
                        value={summaryStartDate}
                        onChange={(e) => setSummaryStartDate(e.target.value)}
                        className="h-10 rounded-xl border-slate-200 bg-white focus:ring-olive-500/20"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="sumToDate" className="text-xs font-bold text-slate-600 uppercase tracking-wider">End Date</Label>
                      <Input
                        id="sumToDate"
                        type="date"
                        value={summaryEndDate}
                        onChange={(e) => setSummaryEndDate(e.target.value)}
                        className="h-10 rounded-xl border-slate-200 bg-white focus:ring-olive-500/20"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Finished Good</Label>
                      <Select value={summaryProduct} onValueChange={setSummaryProduct}>
                        <SelectTrigger className="h-10 rounded-xl border-slate-200 bg-white">
                          <SelectValue placeholder="All Finished Goods" />
                        </SelectTrigger>
                        <SelectContent className="max-h-60">
                          <SelectItem value="all">All Finished Goods</SelectItem>
                          {uniqueProducts.map((p) => (
                            <SelectItem key={p} value={p}>
                              {p}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Raw Material Name</Label>
                      <Select value={summaryMaterial} onValueChange={setSummaryMaterial}>
                        <SelectTrigger className="h-10 rounded-xl border-slate-200 bg-white">
                          <SelectValue placeholder="Select Raw Material" />
                        </SelectTrigger>
                        <SelectContent className="max-h-60">
                          <SelectItem value="all">All Materials</SelectItem>
                          {uniqueMaterials.map((m) => (
                            <SelectItem key={m} value={m}>
                              {m}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Reset button — top aligned above cards */}
                  <div className="flex justify-end mb-3">
                    <Button
                      variant="outline"
                      type="button"
                      onClick={() => {
                        setSummaryStartDate("")
                        setSummaryEndDate("")
                        setSummaryProduct("all")
                        setSummaryMaterial("all")
                      }}
                      className="h-9 px-5 rounded-xl border-slate-200 hover:bg-slate-50 font-semibold text-sm bg-white shadow-sm"
                      disabled={!summaryStartDate && !summaryEndDate && summaryProduct === "all" && summaryMaterial === "all"}
                    >
                      Reset Summary Filters
                    </Button>
                  </div>

                  {/* Two full-width side-by-side cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {/* Raw Material Card */}
                    <div className="bg-gradient-to-br from-olive-50 to-olive-100/60 p-6 rounded-2xl border border-olive-200/60 shadow-sm flex flex-col items-center text-center">
                      <p className="text-xs font-bold text-olive-800 uppercase tracking-widest mb-2">Raw Material Consumption</p>
                      <p className="text-4xl font-black text-olive-900 mb-1">
                        {materialSummaryData.totalQty.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                      </p>
                      {summaryMaterial && summaryMaterial !== "all" ? (
                        <p className="text-xs text-olive-700 font-medium">
                          of <span className="font-bold">{summaryMaterial}</span>
                        </p>
                      ) : (
                        <p className="text-xs text-olive-700 font-medium">of All Raw Materials</p>
                      )}
                      {rmBreakdown.length > 0 && (
                        <div className="mt-4 w-full max-h-48 overflow-y-auto rounded-xl border border-olive-200 bg-white/70 divide-y divide-olive-100 text-left">
                          {rmBreakdown.map((item) => (
                            <div key={item.name} className="flex justify-between items-center px-4 py-2">
                              <span className="text-xs text-olive-800 font-medium truncate max-w-[65%]">{item.name}</span>
                              <span className="text-xs font-bold text-olive-900 shrink-0">{item.qty.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Finished Good Card */}
                    <div className="bg-gradient-to-br from-blue-50 to-blue-100/60 p-6 rounded-2xl border border-blue-200/60 shadow-sm flex flex-col items-center text-center">
                      <p className="text-xs font-bold text-blue-800 uppercase tracking-widest mb-2">Finished Good Total Qty</p>
                      <p className="text-4xl font-black text-blue-900 mb-1">
                        {summaryFGQty.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                      </p>
                      {summaryProduct && summaryProduct !== "all" ? (
                        <p className="text-xs text-blue-700 font-medium">
                          of <span className="font-bold">{summaryProduct}</span>
                        </p>
                      ) : (
                        <p className="text-xs text-blue-700 font-medium">of All Finished Goods</p>
                      )}
                      {fgBreakdown.length > 0 && (
                        <div className="mt-4 w-full max-h-48 overflow-y-auto rounded-xl border border-blue-200 bg-white/70 divide-y divide-blue-100 text-left">
                          {fgBreakdown.map((item) => (
                            <div key={item.name} className="flex justify-between items-center px-4 py-2">
                              <span className="text-xs text-blue-800 font-medium truncate max-w-[65%]">{item.name}</span>
                              <span className="text-xs font-bold text-blue-900 shrink-0">{item.qty.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Matching logs table */}
                  <div className="border rounded-xl overflow-hidden shadow-sm">
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          {visibleHistoryColumnsMeta.map((col) => (
                            <TableHead key={col.dataKey}>{col.header}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {materialSummaryData.matchingRuns.length > 0 ? (
                          materialSummaryData.matchingRuns.map((item) => (
                            <TableRow key={item._rowIndex} className="hover:bg-olive-50/50 transition-colors">
                              {visibleHistoryColumnsMeta.map((col) => (
                                <TableCell key={col.dataKey} className="whitespace-nowrap text-sm py-2 px-3">
                                  {col.dataKey === "rawMaterials"
                                    ? renderRawMaterials(item)
                                    : col.dataKey === "machineHours"
                                      ? formatMachineHours((item as any)[col.dataKey])
                                      : (item as any)[col.dataKey] || "-"}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))
                        ) : (
                          <TableRow>
                            <TableCell colSpan={visibleHistoryColumnsMeta.length} className="h-32 text-center text-slate-400 italic">
                              No matching production runs found for the selected criteria.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Dialog open={!!viewingMaterials} onOpenChange={(isOpen) => {
        if (!isOpen) {
          setViewingMaterials(null)
          setEditedViewingMaterials([])
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Raw Materials Used</DialogTitle>
            <DialogDescription>Full list of materials and quantities used for this production run.</DialogDescription>
          </DialogHeader>
          <div className="mt-4 max-h-80 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Material Name</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(isAdmin ? editedViewingMaterials : viewingMaterials?.materials || [])
                  .map((material, index) => ({ material, index }))
                  .filter(({ material }) => (material.name || "").trim().toLowerCase() !== "birla white cement")
                  .map(({ material, index }) => (
                  <TableRow key={index}>
                    <TableCell>
                      {material.name}
                    </TableCell>
                    <TableCell className="text-right">
                      {isAdmin ? (
                        <Input
                          type="number"
                          step="any"
                          value={material.quantity}
                          onChange={(e) => {
                            const updated = [...editedViewingMaterials]
                            updated[index] = { ...updated[index], quantity: e.target.value }
                            setEditedViewingMaterials(updated)
                          }}
                          className="text-right"
                        />
                      ) : (
                        material.quantity
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {(() => {
            const activeMaterials = isAdmin ? editedViewingMaterials : viewingMaterials?.materials || [];

            const totalQty = activeMaterials.reduce((sum, material) => {
              const nameLower = normalizeMaterialName(material.name);
              if (
                nameLower === "shmp" ||
                nameLower === "ppf" ||
                nameLower === "ffb flow 796" ||
                nameLower === "ssf 304" ||
                nameLower === "ssf 310" ||
                nameLower === "birla white cement" ||
                nameLower === "pp bag (25 kgs)" ||
                nameLower === "pp bag (50 kgs)" ||
                nameLower === "ton bag(1 ton)" ||
                nameLower === "pp bag 25kg" ||
                nameLower === "pp bag 25 kg" ||
                nameLower === "pp bag b - 25" ||
                nameLower === "pp bag r - 25" ||
                nameLower === "pasheat-clc pp bags 25 kg" ||
                nameLower === "pce 20"
              ) {
                return sum;
              }
              return sum + (Number(material.quantity) || 0);
            }, 0);

            // Raw materials only exist on real production entries; skip cancelled placeholders,
            // whose jobcards id can equal an actual_production id.
            const viewedItem = historyProductions.find(item => !item.isCancelledPlaceholder && item._rowIndex === viewingMaterials?.rowId);
            const fgQuantity = viewedItem ? (Number(viewedItem.actualQuantity) || 0) : 0;

            const roundedTotal = Number(totalQty.toFixed(2));
            const roundedFG = Number(fgQuantity.toFixed(2));

            const isExceeded = roundedFG > 0 && roundedTotal > roundedFG;
            const isLow = roundedFG > 0 && roundedTotal > 0 && roundedTotal < roundedFG;



            // Find specific quantities for PP Bags, PPF, SHMP
            const pp25 = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "pp bag (25 kgs)");
            const pp50 = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "pp bag (50 kgs)");
            const pp25kg = activeMaterials.find(m => {
              const nameLower = (m.name || "").trim().toLowerCase();
              return nameLower === "pp bag 25kg" || nameLower === "pp bag 25 kg";
            });
            const shmp = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "shmp");
            const ppf = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "ppf");
            const ffbFlow = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "ffb flow 796");
            const birlaCement = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "birla white cement");
            const pce20 = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "pce 20");

            const pce20Qty = pce20 ? (Number(pce20.quantity) || 0) : 0;
            const pp25Qty = pp25 ? (Number(pp25.quantity) || 0) : 0;
            const pp50Qty = pp50 ? (Number(pp50.quantity) || 0) : 0;
            const pp25kgQty = pp25kg ? (Number(pp25kg.quantity) || 0) : 0;
            const pasheatBag = activeMaterials.find(m => normalizeMaterialName(m.name) === "pasheat-clc pp bags 25 kg");
            const pasheatBagQty = pasheatBag ? (Number(pasheatBag.quantity) || 0) : 0;
            const ppBagR = activeMaterials.find(m => normalizeMaterialName(m.name) === "pp bag r - 25");
            const ppBagRQty = ppBagR ? (Number(ppBagR.quantity) || 0) : 0;
            const ppBagB = activeMaterials.find(m => normalizeMaterialName(m.name) === "pp bag b - 25");
            const ppBagBQty = ppBagB ? (Number(ppBagB.quantity) || 0) : 0;
            const shmpQty = shmp ? (Number(shmp.quantity) || 0) : 0;
            const ppfQty = ppf ? (Number(ppf.quantity) || 0) : 0;
            const ffbFlowQty = ffbFlow ? (Number(ffbFlow.quantity) || 0) : 0;
            const birlaCementQty = birlaCement ? (Number(birlaCement.quantity) || 0) : 0;

            return (
              <div className="mt-4 pt-4 border-t space-y-2 text-sm font-semibold text-slate-800">
                <div className={`flex justify-between border-b pb-1 ${isExceeded ? "text-red-600 bg-red-50 p-1.5 rounded-lg border border-red-200" : isLow ? "text-orange-600 bg-orange-50 p-1.5 rounded-lg border border-orange-200" : ""}`}>
                  <span>Total Qty :</span>
                  <span>{totalQty.toFixed(2)}</span>
                </div>
                {(pp25Qty > 0 || pp50Qty > 0 || pp25kgQty > 0 || pasheatBagQty > 0 || ppBagRQty > 0 || ppBagBQty > 0) && (
                  <div className="space-y-1 pt-1">
                    <div className="text-xs text-slate-400 uppercase tracking-wider font-bold">Packaging Bags</div>
                    {ppBagRQty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>PP BAG R - 25:</span>
                        <span>{ppBagRQty}</span>
                      </div>
                    )}
                    {ppBagBQty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>PP BAG B - 25:</span>
                        <span>{ppBagBQty}</span>
                      </div>
                    )}
                    {pasheatBagQty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>Pasheat-CLC PP Bags 25 Kg:</span>
                        <span>{pasheatBagQty}</span>
                      </div>
                    )}
                    {pp25Qty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>PP Bag (25 kgs):</span>
                        <span>{pp25Qty}</span>
                      </div>
                    )}
                    {pp50Qty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>Pp Bag (50 kgs):</span>
                        <span>{pp50Qty}</span>
                      </div>
                    )}
                    {pp25kgQty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>PP BAG 25KG:</span>
                        <span>{pp25kgQty}</span>
                      </div>
                    )}
                  </div>
                )}
                {(shmpQty > 0 || ppfQty > 0 || ffbFlowQty > 0 || birlaCementQty > 0 || pce20Qty > 0) && (
                  <div className="space-y-1 pt-1 border-t border-dashed mt-1">
                    <div className="text-xs text-slate-400 uppercase tracking-wider font-bold">Excluded Additives</div>
                    {shmpQty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>SHMP:</span>
                        <span>{shmpQty}</span>
                      </div>
                    )}
                    {ppfQty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>PPF:</span>
                        <span>{ppfQty}</span>
                      </div>
                    )}
                    {ffbFlowQty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>FFB Flow 796:</span>
                        <span>{ffbFlowQty}</span>
                      </div>
                    )}
                    {birlaCementQty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>Birla White Cement:</span>
                        <span>{birlaCementQty}</span>
                      </div>
                    )}
                    {pce20Qty > 0 && (
                      <div className="flex justify-between text-slate-600 font-medium pl-2">
                        <span>PCE 20:</span>
                        <span>{pce20Qty}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {isAdmin && (
            <div className="flex justify-end gap-2 pt-4 border-t">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setViewingMaterials(null)
                  setEditedViewingMaterials([])
                }}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="button" onClick={handleSaveViewingMaterials} disabled={isSubmitting}>
                {isSubmitting ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Log Production for JC: {selectedJobCard?.jobCardNo}</DialogTitle>
            <DialogDescription>Enter the final production details. Fields with * are required.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-6 p-1">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-4 p-4 border rounded-lg bg-muted/50">
              <div>
                <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">DO No.</Label>
                <p className="text-sm font-bold text-olive-800">{selectedJobCard?.deliveryOrderNo}</p>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Party Name</Label>
                <p className="text-sm font-medium">{selectedJobCard?.partyName}</p>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Product</Label>
                <p className="text-sm font-medium">{selectedJobCard?.productName}</p>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Supervisor</Label>
                <p className="text-sm font-medium">{selectedJobCard?.supervisorName}</p>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Total Qty</Label>
                <p className="text-sm font-bold text-blue-800">{selectedJobCard?.quantity ?? 0}</p>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Pending Qty</Label>
                <p className="text-sm font-bold text-red-800 border-none bg-transparent">
                  {Math.max(0, (selectedJobCard?.quantity || 0) - (selectedJobCard?.totalMade || 0))}
                </p>
              </div>
            </div>
            
            {/* ── MAJOR INPUT: FG Quantity ── */}
            <div className="bg-indigo-50/50 border-2 border-indigo-100 rounded-2xl p-8 shadow-sm flex flex-col items-center transition-all hover:border-indigo-200">
              <Label 
                htmlFor="qtyFG_major" 
                className="text-sm font-black text-indigo-900 uppercase tracking-widest mb-4 flex items-center gap-2"
              >
                <Factory className="h-4 w-4 text-indigo-600" />
                Finished Goods (FG) Quantity Produced <span className="text-red-500">*</span>
              </Label>
              <div className="relative w-full max-w-[280px]">
                <Input
                  id="qtyFG_major"
                  type="number"
                  min="0"
                  step="any"
                  className={`h-20 text-4xl font-black text-center rounded-2xl shadow-xl transition-all ${
                    formErrors.quantityFG 
                      ? "border-red-500 ring-2 ring-red-100 focus-visible:ring-red-500 text-red-700" 
                      : "border-indigo-200 focus-visible:ring-indigo-500 text-indigo-700 bg-white"
                  }`}
                  placeholder="0.00"
                  value={formData.quantityFG}
                  onChange={(e) => setFormData({ ...formData, quantityFG: e.target.value })}
                />
                <div className="absolute -bottom-6 left-0 right-0 text-center">
                  {formErrors.quantityFG ? (
                    <p className="text-[10px] text-red-600 font-bold uppercase tracking-tighter">{formErrors.quantityFG}</p>
                  ) : (
                    <p className="text-[10px] text-indigo-400 font-bold uppercase tracking-tighter">Enter total quantity made in this run</p>
                  )}
                </div>
              </div>
            </div>

            {/* Consumption Comparison Section */}
            {(() => {
              const currentOrderNo = selectedJobCard?.deliveryOrderNo?.trim();
              const comp = findMatchingComposition(currentOrderNo, selectedJobCard?.productName);
              const fgQty = Number(formData.quantityFG) || 0;
              const compMaterials = comp?.materials || [];

              return (
                <div className="space-y-5 pt-2">
                  {/* Header */}
                  <div className="flex items-center justify-between">
                    <Label className="text-base font-bold text-gray-800">Consumption Comparison (Expected vs Actual)</Label>
                    <div className="text-[10px] bg-slate-100 px-2 py-1 rounded text-slate-500 font-medium">
                      Calculated based on {formData.quantityFG || "0"} FG
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                    {/* ── EXPECTED (read-only, always pre-filled) ── */}
                    <div className="flex flex-col">
                      <div className="rounded-t-xl px-3 py-2 bg-blue-600 text-white text-xs font-bold tracking-wide text-center">
                        EXPECTED (FROM COMPOSITION)
                      </div>
                      <div className="border border-t-0 rounded-b-xl overflow-hidden shadow-sm bg-white">
                        <Table>
                          <TableHeader className="bg-blue-50/60">
                            <TableRow>
                              <TableHead className="text-xs font-bold text-blue-900">Material Name</TableHead>
                              <TableHead className="text-xs font-bold text-blue-900 text-right">Comp %</TableHead>
                              <TableHead className="text-xs font-bold text-blue-900 text-right">Exp. Qty</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {compMaterials.length > 0 ? compMaterials.map((m, i) => {
                              const expQty = fgQty * (m.percentage / 100);
                              return (
                                <TableRow key={i} className="hover:bg-blue-50/30">
                                  <TableCell className="py-2 text-xs font-medium text-gray-700">{m.name}</TableCell>
                                  <TableCell className="py-2 text-right text-xs text-gray-500">{m.percentage.toFixed(2)}%</TableCell>
                                  <TableCell className="py-2 text-right text-xs font-bold text-blue-600">{expQty > 0 ? expQty.toFixed(2) : "—"}</TableCell>
                                </TableRow>
                              );
                            }) : (
                              <TableRow>
                                <TableCell colSpan={3} className="text-center text-xs italic py-6 text-gray-400">
                                  No composition found for this order.
                                </TableCell>
                              </TableRow>
                            )}
                          </TableBody>
                        </Table>
                      </div>
                    </div>

                    {/* ── ACTUAL (editable) ── */}
                    <div className="flex flex-col gap-2">
                      <div className="rounded-t-xl px-3 py-2 bg-emerald-600 text-white text-xs font-bold tracking-wide text-center">
                        ACTUAL (ENTERED)
                      </div>
                      <div className="border border-t-0 rounded-b-xl overflow-hidden shadow-sm bg-white">
                        <Table>
                          <TableHeader className="bg-emerald-50/60">
                            <TableRow>
                              <TableHead className="text-xs font-bold text-emerald-900 min-w-[160px]">Material</TableHead>
                              <TableHead className="text-xs font-bold text-emerald-900 text-right min-w-[90px]">Qty</TableHead>
                              <TableHead className="w-8"></TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {formData.rawMaterials.map((rm, idx) => (
                              <TableRow key={idx} className="hover:bg-emerald-50/30">
                                <TableCell className="py-1.5 pr-1">
                                  <Select
                                    value={rm.name}
                                    onValueChange={(val) => {
                                      const updated = [...formData.rawMaterials];
                                      updated[idx] = { ...updated[idx], name: val };
                                      setFormData({ ...formData, rawMaterials: updated });
                                    }}
                                  >
                                    <SelectTrigger className="h-8 text-xs border-emerald-200 focus:ring-emerald-400">
                                      <SelectValue placeholder="Select material…" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {materialsList.map((mat) => (
                                        <SelectItem key={mat} value={mat}>{mat}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </TableCell>
                                <TableCell className="py-1.5 px-1">
                                  <Input
                                    type="number"
                                    step="any"
                                    placeholder="Qty"
                                    value={rm.quantity}
                                    onChange={(e) => {
                                      const updated = [...formData.rawMaterials];
                                      updated[idx] = { ...updated[idx], quantity: e.target.value };
                                      setFormData({ ...formData, rawMaterials: updated });
                                    }}
                                    className="h-8 text-xs font-bold text-emerald-700 border-emerald-200 focus:ring-emerald-400"
                                  />
                                </TableCell>
                                <TableCell className="py-1.5 text-center">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-red-400 hover:text-red-600 hover:bg-red-50"
                                    onClick={() => handleRemoveMaterial(idx)}
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </Button>
                                </TableCell>
                              </TableRow>
                            ))}
                            {formData.rawMaterials.length === 0 && (
                              <TableRow>
                                <TableCell colSpan={3} className="text-center text-xs italic py-6 text-gray-400">
                                  Click &quot;+ Add Row&quot; to log actual materials.
                                </TableCell>
                              </TableRow>
                            )}
                          </TableBody>
                        </Table>
                      </div>

                      {/* Add Row + validation error */}
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          disabled={formData.rawMaterials.length >= 20}
                          onClick={() => {
                            const usedNames = formData.rawMaterials.map(r => r.name.toLowerCase());
                            const nextComp = compMaterials.find(m => !usedNames.includes(m.name.toLowerCase()));
                            setFormData(prev => ({
                              ...prev,
                              rawMaterials: [...prev.rawMaterials, { name: nextComp?.name ?? "", quantity: "" }]
                            }));
                          }}
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" /> Add Row
                        </Button>
                        {formErrors.rawMaterials && (
                          <p className="text-xs text-red-600">{formErrors.rawMaterials}</p>
                        )}
                      </div>

                      {(() => {
                        const activeMaterials = formData.rawMaterials;

                        const totalQty = activeMaterials.reduce((sum, material) => {
                          const nameLower = normalizeMaterialName(material.name);
                          if (
                            nameLower === "shmp" ||
                            nameLower === "ppf" ||
                            nameLower === "ffb flow 796" ||
                            nameLower === "ssf 304" ||
                            nameLower === "ssf 310" ||
                            nameLower === "birla white cement" ||
                            nameLower === "pp bag (25 kgs)" ||
                            nameLower === "pp bag (50 kgs)" ||
                            nameLower === "ton bag(1 ton)" ||
                            nameLower === "pp bag 25kg" ||
                            nameLower === "pp bag 25 kg" ||
                            nameLower === "pp bag b - 25" ||
                            nameLower === "pp bag r - 25" ||
                            nameLower === "pasheat-clc pp bags 25 kg" ||
                            nameLower === "pce 20"
                          ) {
                            return sum;
                          }
                          return sum + (Number(material.quantity) || 0);
                        }, 0);

                        const fgQuantity = Number(formData.quantityFG) || 0;

                        const roundedTotal = Number(totalQty.toFixed(2));
                        const roundedFG = Number(fgQuantity.toFixed(2));

                        const isExceeded = roundedFG > 0 && roundedTotal > roundedFG;
                        const isLow = roundedFG > 0 && roundedTotal > 0 && roundedTotal < roundedFG;

                        // Find specific quantities for PP Bags, PPF, SHMP
                        const pp25 = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "pp bag (25 kgs)");
                        const pp50 = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "pp bag (50 kgs)");
                        const pp25kg = activeMaterials.find(m => {
                          const nameLower = (m.name || "").trim().toLowerCase();
                          return nameLower === "pp bag 25kg" || nameLower === "pp bag 25 kg";
                        });
                        const shmp = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "shmp");
                        const ppf = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "ppf");
                        const ffbFlow = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "ffb flow 796");
                        const birlaCement = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "birla white cement");

                        const pce20 = activeMaterials.find(m => (m.name || "").trim().toLowerCase() === "pce 20");

                        const pce20Qty = pce20 ? (Number(pce20.quantity) || 0) : 0;
                        const pp25Qty = pp25 ? (Number(pp25.quantity) || 0) : 0;
                        const pp50Qty = pp50 ? (Number(pp50.quantity) || 0) : 0;
                        const pp25kgQty = pp25kg ? (Number(pp25kg.quantity) || 0) : 0;
                        const pasheatBag = activeMaterials.find(m => normalizeMaterialName(m.name) === "pasheat-clc pp bags 25 kg");
                        const pasheatBagQty = pasheatBag ? (Number(pasheatBag.quantity) || 0) : 0;
                        const ppBagR = activeMaterials.find(m => normalizeMaterialName(m.name) === "pp bag r - 25");
                        const ppBagRQty = ppBagR ? (Number(ppBagR.quantity) || 0) : 0;
                        const ppBagB = activeMaterials.find(m => normalizeMaterialName(m.name) === "pp bag b - 25");
                        const ppBagBQty = ppBagB ? (Number(ppBagB.quantity) || 0) : 0;
                        const shmpQty = shmp ? (Number(shmp.quantity) || 0) : 0;
                        const ppfQty = ppf ? (Number(ppf.quantity) || 0) : 0;
                        const ffbFlowQty = ffbFlow ? (Number(ffbFlow.quantity) || 0) : 0;
                        const birlaCementQty = birlaCement ? (Number(birlaCement.quantity) || 0) : 0;

                        return (
                          <div className="mt-4 pt-4 border-t space-y-2 text-sm font-semibold text-slate-800">
                            <div className={`flex justify-between border-b pb-1 ${isExceeded ? "text-red-600 bg-red-50 p-1.5 rounded-lg border border-red-200" : isLow ? "text-orange-600 bg-orange-50 p-1.5 rounded-lg border border-orange-200" : ""}`}>
                              <span>Total Qty :</span>
                              <span>{totalQty.toFixed(2)}</span>
                            </div>
                            {(pp25Qty > 0 || pp50Qty > 0 || pp25kgQty > 0 || pasheatBagQty > 0 || ppBagRQty > 0 || ppBagBQty > 0) && (
                              <div className="space-y-1 pt-1">
                                <div className="text-xs text-slate-400 uppercase tracking-wider font-bold">Packaging Bags</div>
                                {ppBagRQty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>PP BAG R - 25:</span>
                                    <span>{ppBagRQty}</span>
                                  </div>
                                )}
                                {ppBagBQty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>PP BAG B - 25:</span>
                                    <span>{ppBagBQty}</span>
                                  </div>
                                )}
                                {pasheatBagQty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>Pasheat-CLC PP Bags 25 Kg:</span>
                                    <span>{pasheatBagQty}</span>
                                  </div>
                                )}
                                {pp25Qty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>PP Bag (25 kgs):</span>
                                    <span>{pp25Qty}</span>
                                  </div>
                                )}
                                {pp50Qty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>Pp Bag (50 kgs):</span>
                                    <span>{pp50Qty}</span>
                                  </div>
                                )}
                                {pp25kgQty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>PP BAG 25KG:</span>
                                    <span>{pp25kgQty}</span>
                                  </div>
                                )}
                              </div>
                            )}
                            {(shmpQty > 0 || ppfQty > 0 || ffbFlowQty > 0 || birlaCementQty > 0 || pce20Qty > 0) && (
                              <div className="space-y-1 pt-1 border-t border-dashed mt-1">
                                <div className="text-xs text-slate-400 uppercase tracking-wider font-bold">Excluded Additives</div>
                                {shmpQty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>SHMP:</span>
                                    <span>{shmpQty}</span>
                                  </div>
                                )}
                                {ppfQty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>PPF:</span>
                                    <span>{ppfQty}</span>
                                  </div>
                                )}
                                {ffbFlowQty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>FFB Flow 796:</span>
                                    <span>{ffbFlowQty}</span>
                                  </div>
                                )}
                                {birlaCementQty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>Birla White Cement:</span>
                                    <span>{birlaCementQty}</span>
                                  </div>
                                )}
                                {pce20Qty > 0 && (
                                  <div className="flex justify-between text-slate-600 font-medium pl-2">
                                    <span>PCE 20:</span>
                                    <span>{pce20Qty}</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                  </div>

                  {/* ── PROFIT / LOSS VARIANCE PANEL REMOVED FROM UI (Calculation remains in background) ── */}

                  {formErrors.quantityFG && (
                    <p className="text-xs text-red-600">{formErrors.quantityFG}</p>
                  )}
                </div>
              );
            })()}

            {/* Other Form Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t pt-6">
              <div>
                <Label htmlFor="productionDate" className="font-semibold">Date of Production</Label>
                <Input
                  id="productionDate"
                  type="date"
                  value={formData.productionDate}
                  onChange={(e) => setFormData({ ...formData, productionDate: e.target.value })}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor="machineRunningHour" className="font-semibold">
                  Machine Running Hour <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="machineRunningHour"
                  type="number"
                  step="any"
                  min="0.01"
                  placeholder="e.g. 8.5"
                  value={formData.machineRunningHour}
                  onChange={(e) => setFormData({ ...formData, machineRunningHour: e.target.value })}
                  className={formErrors.machineRunningHour ? "border-red-500 mt-1.5" : "mt-1.5"}
                />
                {formErrors.machineRunningHour && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.machineRunningHour}</p>
                )}
              </div>
            </div>

            <div>
              <Label htmlFor="remarks" className="font-semibold flex items-center gap-2">
                <span>Remarks</span>
                <span className="text-xs text-gray-500 font-normal">(Optional)</span>
              </Label>
              <Input
                id="remarks"
                type="text"
                placeholder="Enter any production notes"
                value={formData.remarks}
                onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                className="mt-1.5"
              />
            </div>


            <div className="flex justify-between items-center pt-4 border-t">
              <div>
                {selectedJobCard && (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => handleOpenCancelJcFromPending(selectedJobCard)}
                    disabled={isSubmitting}
                  >
                    Cancel Job Card
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting} className="bg-olive-600 text-white hover:bg-olive-700">
                  {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save Production
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Job Card Dialog */}
      <Dialog open={isCancelJcDialogOpen} onOpenChange={setIsCancelJcDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel Job Card: {selectedJobCard?.jobCardNo}</DialogTitle>
            <DialogDescription>
              Enter the quantity to cancel and provide remarks/reason.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCancelJcSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cancelJcQty">Cancel Quantity *</Label>
              <Input
                id="cancelJcQty"
                type="number"
                step="any"
                min="0"
                value={cancelJcQty}
                onChange={(e) => setCancelJcQty(e.target.value)}
                placeholder="Enter quantity to cancel"
                required
              />
              {selectedJobCard && (
                <p className="text-xs text-gray-500">
                  Total Job Card Quantity: {selectedJobCard.quantity} (Pending: {Number(((selectedJobCard.quantity || 0) - (selectedJobCard.totalMade || 0)).toFixed(4))})
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="cancelJcRemarks">Remarks *</Label>
              <Textarea
                id="cancelJcRemarks"
                value={cancelJcRemarks}
                onChange={(e) => setCancelJcRemarks(e.target.value)}
                placeholder="Enter reason for cancellation"
                rows={3}
                required
              />
            </div>

            <div className="flex justify-end gap-2 pt-4">
              <Button type="button" variant="outline" onClick={() => setIsCancelJcDialogOpen(false)} disabled={isSubmitting}>
                No, Keep it
              </Button>
              <Button type="submit" variant="destructive" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Yes, Cancel Job Card
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

