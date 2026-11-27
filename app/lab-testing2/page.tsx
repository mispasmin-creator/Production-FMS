"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { Loader2, AlertTriangle, CalendarIcon, TestTube2, History, Settings, Eye, Search, FileDown } from "lucide-react"
import { format } from "date-fns"
import { supabase } from "@/lib/supabase"
import { useAuth, FIRM_MAP } from "@/lib/auth"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHeader, TableRow, TableHead } from "@/components/ui/table"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"
import { jsPDF } from "jspdf"
import autoTable from "jspdf-autotable"

// Type Definitions
interface RawMaterial {
  name: string
  quantity: number | string
}

interface ProductionItem {
  id: string | number
  productionId?: number | string
  jobCardNo: string
  deliveryOrderNo: string
  partyName: string
  productName: string
  quantity: number
  expectedDeliveryDate: string
  plannedDate: string
  priority: string
  dateOfProduction: string
  supervisorName: string
  shift: string
  rawMaterials: RawMaterial[]
  machineHours: string
  labTest1Status: string
  firmName: string
}

interface HistoryItem {
  id: string | number
  productionId?: number | string
  jobCardNo: string
  deliveryOrderNo: string
  partyName: string
  productName: string
  quantity: number
  test1Status: string
  dateOfTest2: string
  testedBy: string
  test2Status: string
  bdAt110?: string
  ccsAt100?: string
  ccsAt1100: string
  plcAt1100: string
  bdAt1100: string
  test2CompletedAt: string
  firmName: string
}

// Table Names
const JOBCARDS_TABLE = "jobcards"
const MASTER_TABLE = "master"
const PRODUCTION_TABLE = "production"
const ACTUAL_PRODUCTION_TABLE = "actual_production"
const COSTING_RESPONSE_TABLE = "costing_response"

// Add this function for formatting machine hours
const formatMachineHours = (hours: any) => {
  if (!hours || hours === "-") return "-"
  const hoursStr = String(hours)
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(hoursStr)) return hoursStr
  
  const numHours = Number.parseFloat(hoursStr)
  if (!isNaN(numHours)) {
    const wholeHours = Math.floor(numHours)
    const minutes = Math.floor((numHours - wholeHours) * 60)
    const seconds = Math.floor(((numHours - wholeHours) * 60 - minutes) * 60)
    return `${wholeHours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`
  }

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
  { header: "ID", dataKey: "productionId", toggleable: true },
  { header: "Job Card No.", dataKey: "jobCardNo", alwaysVisible: true, toggleable: false },
  { header: "Firm Name", dataKey: "firmName", toggleable: true },
  { header: "Party Name", dataKey: "partyName", toggleable: true },
  { header: "Delivery Order No.", dataKey: "deliveryOrderNo", toggleable: true },
  { header: "Product Name", dataKey: "productName", toggleable: true },
  { header: "Quantity", dataKey: "quantity", toggleable: true },
  { header: "Expected Delivery Date", dataKey: "expectedDeliveryDate", toggleable: true },
  { header: "Priority", dataKey: "priority", toggleable: true },
  { header: "Planned Date", dataKey: "plannedDate", toggleable: true },
  { header: "Date of Production", dataKey: "dateOfProduction", toggleable: true },
  { header: "Supervisor Name", dataKey: "supervisorName", toggleable: true },
  { header: "Shift", dataKey: "shift", toggleable: true },
  { header: "Raw Materials", dataKey: "rawMaterials", toggleable: true },
  { header: "Machine Hours", dataKey: "machineHours", toggleable: true },
  { header: "Lab Test 1 Status", dataKey: "labTest1Status", toggleable: true },
]

const HISTORY_COLUMNS_META = [
  { header: "Planned Date", dataKey: "plannedDate", toggleable: true },
  { header: "Actual Date", dataKey: "test2CompletedAt", toggleable: true },
  { header: "ID", dataKey: "productionId", toggleable: true },
  { header: "Job Card No.", dataKey: "jobCardNo", alwaysVisible: true, toggleable: false },
  { header: "Firm Name", dataKey: "firmName", toggleable: true },
  { header: "Party Name", dataKey: "partyName", toggleable: true },
  { header: "Product Name", dataKey: "productName", toggleable: true },
  { header: "Delivery Order No.", dataKey: "deliveryOrderNo", toggleable: true },
  { header: "Quantity", dataKey: "quantity", toggleable: true },
  { header: "Test 1 Status", dataKey: "test1Status", toggleable: true },
  { header: "Date of Test 2", dataKey: "dateOfTest2", toggleable: true },
  { header: "Tested By", dataKey: "testedBy", toggleable: true },
  { header: "Test 2 Status", dataKey: "test2Status", toggleable: true },
  { header: "BD at 110°C", dataKey: "bdAt110", toggleable: true },
  { header: "CCS at 100°C", dataKey: "ccsAt100", toggleable: true },
  { header: "CCS at 1100°C", dataKey: "ccsAt1100", toggleable: true },
  { header: "PLC at 1100°C", dataKey: "plcAt1100", toggleable: true },
  { header: "BD at 1100°C", dataKey: "bdAt1100", toggleable: true },
]

// Initial State for Form
const initialFormState = {
  dateOfTest: new Date(),
  testStatus: "",
  bdAt110: "",
  ccsAt100: "",
  bdAt1100: "",
  ccsAt1100: "",
  plcAt1100: "",
  testedBy: "",
  remarks: "",
}

const hasValue = (value: any) => {
  if (value === null || value === undefined) return false
  const normalized = String(value).trim().toLowerCase()
  return normalized !== "" && normalized !== "-" && normalized !== "null" && normalized !== "undefined"
}

const isCancelledStatus = (value: any) => String(value || "").trim().toLowerCase() === "cancelled"
const normalizeKey = (value: any) => String(value || "").trim().toLowerCase()
const makeOrderProductKey = (orderNo: any, productName: any) =>
  `${normalizeKey(orderNo)}::${normalizeKey(productName)}`

const parseUIDate = (dateStr: string) => {
  if (!dateStr || dateStr === "-") return null
  const parts = dateStr.split("/")
  if (parts.length !== 3) return null
  const day = parseInt(parts[0], 10)
  const month = parseInt(parts[1], 10) - 1
  let year = parseInt(parts[2], 10)
  if (parts[2].length === 2) {
    year += 2000
  }
  const date = new Date(year, month, day)
  return isNaN(date.getTime()) ? null : date
}

export default function LabTesting2Page() {
  const { user } = useAuth()
  const [pendingTests, setPendingTests] = useState<ProductionItem[]>([])
  const [historyTests, setHistoryTests] = useState<HistoryItem[]>([])
  const [statusOptions, setStatusOptions] = useState<string[]>([])
  const [testedByOptions, setTestedByOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [selectedTest, setSelectedTest] = useState<ProductionItem | null>(null)
  const [formData, setFormData] = useState(initialFormState)
  const [formErrors, setFormErrors] = useState<Record<string, string | null>>({})
  const [activeTab, setActiveTab] = useState("pending")
  const [visiblePendingColumns, setVisiblePendingColumns] = useState<Record<string, boolean>>({})
  const [visibleHistoryColumns, setVisibleHistoryColumns] = useState<Record<string, boolean>>({})
  const [viewingMaterials, setViewingMaterials] = useState<RawMaterial[] | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [productFilter, setProductFilter] = useState("all")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")

  const uniqueProductsForFilter = useMemo(() => {
    const products = new Set<string>()
    pendingTests.forEach((item) => {
      if (item.productName) products.add(item.productName.trim())
    })
    historyTests.forEach((item) => {
      if (item.productName) products.add(item.productName.trim())
    })
    return Array.from(products).sort()
  }, [pendingTests, historyTests])

  const filteredPending = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    let list = pendingTests

    if (productFilter !== "all") {
      list = list.filter((item) => String(item.productName || "").trim().toLowerCase() === productFilter.toLowerCase())
    }

    if (fromDate || toDate) {
      const from = fromDate ? new Date(fromDate) : null
      if (from) from.setHours(0, 0, 0, 0)
      const to = toDate ? new Date(toDate) : null
      if (to) to.setHours(23, 59, 59, 999)

      list = list.filter((item) => {
        const itemDate = parseUIDate(item.dateOfProduction || item.plannedDate || "")
        if (!itemDate) return false
        if (from && itemDate < from) return false
        if (to && itemDate > to) return false
        return true
      })
    }

    if (!q) return list
    return list.filter(item =>
      (item.jobCardNo || "").toLowerCase().includes(q) ||
      (item.deliveryOrderNo || "").toLowerCase().includes(q) ||
      (item.productName || "").toLowerCase().includes(q) ||
      (item.partyName || "").toLowerCase().includes(q) ||
      (item.supervisorName || "").toLowerCase().includes(q)
    )
  }, [pendingTests, searchQuery, fromDate, toDate, productFilter])

  const filteredHistory = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    let list = historyTests

    if (productFilter !== "all") {
      list = list.filter((item) => String(item.productName || "").trim().toLowerCase() === productFilter.toLowerCase())
    }

    if (fromDate || toDate) {
      const from = fromDate ? new Date(fromDate) : null
      if (from) from.setHours(0, 0, 0, 0)
      const to = toDate ? new Date(toDate) : null
      if (to) to.setHours(23, 59, 59, 999)

      list = list.filter((item) => {
        const itemDate = parseUIDate(item.dateOfTest2)
        if (!itemDate) return false
        if (from && itemDate < from) return false
        if (to && itemDate > to) return false
        return true
      })
    }

    if (!q) return list
    return list.filter(item =>
      (item.jobCardNo || "").toLowerCase().includes(q) ||
      (item.deliveryOrderNo || "").toLowerCase().includes(q) ||
      (item.productName || "").toLowerCase().includes(q) ||
      (item.partyName || "").toLowerCase().includes(q) ||
      (item.testedBy || "").toLowerCase().includes(q)
    )
  }, [historyTests, searchQuery, fromDate, toDate, productFilter])

  const pendingTotalQty = useMemo(
    () => filteredPending.reduce((total, item) => total + (Number(item.quantity) || 0), 0),
    [filteredPending]
  )

  const historyTotalQty = useMemo(
    () => filteredHistory.reduce((total, item) => total + (Number(item.quantity) || 0), 0),
    [filteredHistory]
  )

  const handleExportPDF = () => {
    const doc = new jsPDF("landscape")
    const isPending = activeTab === "pending"
    const title = isPending ? "Lab Testing 2 - Pending Tests" : "Lab Testing 2 - Test History"
    const columnsMeta = isPending ? visiblePendingColumnsMeta : visibleHistoryColumnsMeta
    const dataList = isPending ? filteredPending : filteredHistory

    const exportColumns = columnsMeta.filter(col => col.dataKey !== "actionColumn")
    const headers = exportColumns.map(col => col.header)
    const rows = dataList.map(item => {
      return exportColumns.map(col => {
        const key = col.dataKey
        const value = (item as any)[key]
        if (key === "rawMaterials") {
          const materials = value as RawMaterial[]
          if (!materials || materials.length === 0) return "-"
          return materials.map(m => `${m.name}: ${m.quantity}`).join(", ")
        }
        if (key === "machineHours") {
          return formatMachineHours(value)
        }
        return value !== undefined && value !== null ? String(value) : "-"
      })
    })

    const colCount = exportColumns.length
    const fontSize = colCount > 15 ? 6 : colCount > 11 ? 7 : 8
    const cellPadding = colCount > 15 ? 1 : colCount > 11 ? 1.5 : 2
    const startY = fromDate || toDate ? 22 : 15

    doc.setFontSize(14)
    doc.text(title, 8, 10)

    if (fromDate || toDate) {
      doc.setFontSize(9)
      doc.text(`Date Range: ${fromDate || "Any"} to ${toDate || "Any"}`, 8, 16)
    }

    autoTable(doc, {
      head: [headers],
      body: rows,
      startY: startY,
      margin: { left: 8, right: 8 },
      theme: "grid",
      styles: { 
        fontSize: fontSize, 
        cellPadding: cellPadding,
        overflow: "linebreak" 
      },
      headStyles: { fillColor: [107, 110, 48] },
      bodyStyles: { textColor: [0, 0, 0] }
    })

    doc.save(`${title.toLowerCase().replace(/ /g, "_")}_${format(new Date(), "yyyyMMdd")}.pdf`)
  }

  useEffect(() => {
    const initializeVisibility = (columnsMeta: any[]) => {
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
        { data: masterData, error: masterErr },
        { data: productionData, error: prodErr },
        { data: actualProductionData, error: actualProdErr },
        { data: costingResponseData, error: costingErr }
      ] = await Promise.all([
        supabase.from(JOBCARDS_TABLE).select("*"),
        supabase.from(MASTER_TABLE).select("*"),
        supabase.from(PRODUCTION_TABLE).select("*"),
        supabase.from(ACTUAL_PRODUCTION_TABLE).select("*"),
        supabase.from(COSTING_RESPONSE_TABLE).select("*"),
      ])

      if (jobCardsErr) throw jobCardsErr
      if (masterErr) throw masterErr
      if (prodErr) throw prodErr
      if (actualProdErr) throw actualProdErr
      if (costingErr) throw costingErr

      const costingDataMap = new Map()
      ;(costingResponseData || []).forEach((row: any) => {
        const orderNo = row["Order No."] ? String(row["Order No."]).trim() : ""
        const productName = row["product name"] ? String(row["product name"]).trim() : ""
        if (orderNo) {
          const costingInfo = {
            compositionNo: row["Composition No."] ? String(row["Composition No."]).trim() : "",
            productName,
            plannedDate: row["Planned 2"] ? format(new Date(row["Planned 2"]), "dd/MM/yyyy HH:mm:ss") : "",
          }
          costingDataMap.set(makeOrderProductKey(orderNo, productName), costingInfo)
          if (!costingDataMap.has(normalizeKey(orderNo))) costingDataMap.set(normalizeKey(orderNo), costingInfo)
        }
      })

      const buildActualProductionInfo = (row: any) => {
        const jobCardNo = String(row["Job Card No."] || "").trim()
        const materials = []
        for (let i = 1; i <= 20; i++) {
          const name = row[`Raw Material Name ${i}`]
          const quantity = row[`Quantity Of Raw Material ${i}`]
          if (name && String(name).trim()) {
            materials.push({ name: String(name).trim(), quantity: quantity || 0 })
          }
        }

        return {
          id: row.id,
          jobCardNo,
          deliveryOrderNo: String(row["Order No."] || "").trim(),
          partyName: String(row["Party Name"] || "").trim(),
          productName: String(row["Product Name"] || "").trim(),
          quantity: Number(row["Quantity Of FG"] || 0),
          firmName: String(row["FIRM Name"] || "").trim(),
          dateOfProduction: row["Date Of Production"] ? format(new Date(row["Date Of Production"]), "dd/MM/yyyy") : "",
          supervisorName: String(row["Name Of Supervisor"] || "").trim(),
          machineHours: String(row["Machine Running hour"] || "-").trim(),
          rawMaterials: materials,
          planned2: row["Planned2"] || row["Planned 2"],
          actual1: row["Actual1"] || row["Actual 1"],
          actual2: row["Actual2"] || row["Actual 2"],
          actual3: row["Actual3"] || row["Actual 3"],
          planned3: row["Planned3"] || row["Planned 3"],
          status2: row["Status2"] || row["Status 2"],
          status3: row["Status3"] || row["Status 3"],
          dateOfTest2: row["DateOfTest2"] || row["Date Of Test 2"],
          testedBy2: row["TestedBy2"] || row["Tested By 2"],
          bdAt110: row["BDAt110C"] || row["BD At 110C"],
          ccsAt100: row["CCSAt100C"] || row["CCS At 100C"],
          bdAt1100: row["BDAt1100C"] || row["BD At 1100C"],
          ccsAt1100: row["CCSAt1100C"] || row["CCS At 1100C"],
          plcAt1100: row["PLCAt1100C"] || row["PLC At 1100C"],
        }
      }

      const pendingData = (actualProductionData || [])
        .map((row: any) => buildActualProductionInfo(row))
        .filter((row: any) => row.jobCardNo && hasValue(row.actual1) && !hasValue(row.status3))
        .filter((row: any) => !(["Non Tested", "Direct supply"].includes(String(row.status2 || "").trim()) && hasValue(row.actual2)))
        .map((row: any) => {
          const jobCardNo = String(row.jobCardNo || "").trim()
          const deliveryOrderNo = String(row.deliveryOrderNo || "").trim()
          const productName = String(row.productName || "").trim()
          const jobCard = (jobCardsData || []).find(
            (jc: any) =>
              normalizeKey(jc["JC-Job Card Number"]) === normalizeKey(jobCardNo) &&
              normalizeKey(jc["Firm Name"]) === normalizeKey(row.firmName) &&
              normalizeKey(jc["Delivery Order No."]) === normalizeKey(deliveryOrderNo) &&
              normalizeKey(jc["Product Name"]) === normalizeKey(productName)
          ) || (jobCardsData || []).find((jc: any) => normalizeKey(jc["JC-Job Card Number"]) === normalizeKey(jobCardNo))

          // Note: don't skip this record just because the job card's overall
          // Status is "cancelled" — a job card can be *partially* cancelled
          // (remaining unproduced qty voided) while this specific production
          // entry represents genuine, already-completed work that still needs
          // to go through Lab Testing. Excluding on job-card status hid real
          // production entries whenever any portion of their job card was cancelled.

          const productionRow = (productionData || []).find(
            (prodRow: any) =>
              normalizeKey(prodRow["Delivery Order No."]) === normalizeKey(deliveryOrderNo) &&
              normalizeKey(prodRow["Product Name"]) === normalizeKey(productName),
          ) || (productionData || []).find(
            (prodRow: any) => normalizeKey(prodRow["Delivery Order No."]) === normalizeKey(deliveryOrderNo),
          )

          const costingData = costingDataMap.get(makeOrderProductKey(deliveryOrderNo, productName)) ||
                              costingDataMap.get(normalizeKey(deliveryOrderNo)) ||
                              Array.from(costingDataMap.values()).find(c => c.productName.toLowerCase() === productName.toLowerCase()) || 
                              {}

          return {
            id: row.id,
            productionId: productionRow?.id ?? "",
            jobCardNo: jobCardNo,
            deliveryOrderNo: deliveryOrderNo,
            partyName: String(row.partyName || jobCard?.["Party Name"] || ""),
            productName: costingData.productName || productName,
            quantity: Number(row.quantity || 0),
            expectedDeliveryDate: productionRow?.["Expected Delivery Date"] ? format(new Date(productionRow["Expected Delivery Date"]), "dd/MM/yyyy") : "",
            priority: String(productionRow?.["Priority"] || ""),
            dateOfProduction: row.dateOfProduction || "",
            // Lab Test 2's own planned date is Planned2 (Planned3 belongs to the next stage
            // and is still empty while the record is pending here).
            plannedDate: row.planned2 ? format(new Date(row.planned2), "dd/MM/yyyy HH:mm:ss") : (costingData.plannedDate || ""),
            supervisorName: String(row.supervisorName || jobCard?.["Supervisor Name"] || ""),
            shift: String(jobCard?.["Shift"] || ""),
            rawMaterials: row.rawMaterials || [],
            machineHours: row.machineHours || "-",
            labTest1Status: String(row.status2 || "N/A"),
            firmName: String(row.firmName || jobCard?.["Firm Name"] || ""),
          }
        })
        .filter(Boolean)

      const userFirms = user?.firm ? user.firm.split(',').map(f => f.trim()).filter(Boolean) : []
      const isAdmin = user?.role?.toLowerCase() === "admin"
      const filterByFirm = (list: any[]) => {
        if (isAdmin || userFirms.length === 0) return list
        return list.filter((item) => {
          const fName = String(item.firmName || "").toLowerCase()
          return userFirms.some(uf => {
            const firmSearch = uf.toLowerCase()
            const mappedFirmLower = (FIRM_MAP[uf] || uf).toLowerCase()
            return fName.includes(firmSearch) || fName.includes(mappedFirmLower)
          })
        })
      }

      setPendingTests(filterByFirm(pendingData))

      // Filter history: Status 3 filled (Lab Test 2 performed)
      const historyData = (actualProductionData || [])
        .map((row: any) => buildActualProductionInfo(row))
        .filter((row: any) => row.jobCardNo && hasValue(row.status3))
        .map((row: any) => {
          const jobCardNo = String(row.jobCardNo || "").trim()
          const deliveryOrderNo = String(row.deliveryOrderNo || "").trim()
          const productName = String(row.productName || "").trim()
          const jobCard = (jobCardsData || []).find(
            (jc: any) =>
              normalizeKey(jc["JC-Job Card Number"]) === normalizeKey(jobCardNo) &&
              normalizeKey(jc["Firm Name"]) === normalizeKey(row.firmName) &&
              normalizeKey(jc["Delivery Order No."]) === normalizeKey(deliveryOrderNo) &&
              normalizeKey(jc["Product Name"]) === normalizeKey(productName)
          ) || (jobCardsData || []).find((jc: any) => normalizeKey(jc["JC-Job Card Number"]) === normalizeKey(jobCardNo))
          const productionRow = (productionData || []).find(
            (prodRow: any) =>
              normalizeKey(prodRow["Delivery Order No."]) === normalizeKey(deliveryOrderNo) &&
              normalizeKey(prodRow["Product Name"]) === normalizeKey(productName),
          ) || (productionData || []).find(
            (prodRow: any) => normalizeKey(prodRow["Delivery Order No."]) === normalizeKey(deliveryOrderNo),
          )
          const costingData = costingDataMap.get(makeOrderProductKey(deliveryOrderNo, productName)) ||
                              costingDataMap.get(normalizeKey(deliveryOrderNo)) ||
                              Array.from(costingDataMap.values()).find(c => c.productName.toLowerCase() === String(row["Product Name"] || "").trim().toLowerCase()) || 
                              {}

          return {
            id: row.id,
            productionId: productionRow?.id ?? "",
            jobCardNo: jobCardNo,
            deliveryOrderNo: deliveryOrderNo,
            partyName: String(row.partyName || jobCard?.["Party Name"] || ""),
            productName: costingData.productName || productName,
            quantity: Number(row.quantity || 0),
            test1Status: String(row.status2 || "N/A"),
            dateOfTest2: row.dateOfTest2 ? format(new Date(row.dateOfTest2), "dd/MM/yyyy") : "",
            testedBy: String(row.testedBy2 || ""),
            test2Status: String(row.status3 || "N/A"),
            bdAt110: String(row.bdAt110 || ""),
            ccsAt100: String(row.ccsAt100 || ""),
            ccsAt1100: String(row.ccsAt1100 || ""),
            plcAt1100: String(row.plcAt1100 || ""),
            bdAt1100: String(row.bdAt1100 || ""),
            test2CompletedAt: row.actual2 ? format(new Date(row.actual2), "dd/MM/yyyy HH:mm:ss") : (row.actual3 ? format(new Date(row.actual3), "dd/MM/yyyy HH:mm:ss") : ""),
            firmName: String(row.firmName || jobCard?.["Firm Name"] || ""),
            plannedDate: row.planned2 ? format(new Date(row.planned2), "dd/MM/yyyy HH:mm:ss") : "",
          }
        })
        .sort((a, b) => new Date(b.test2CompletedAt).getTime() - new Date(a.test2CompletedAt).getTime())

      setHistoryTests(filterByFirm(historyData))

      // Set options from master data
      const statuses = [...new Set((masterData || []).map((row: any) => String(row["Test Status"] || "")).filter(Boolean))]
      if (!statuses.includes("Tested")) statuses.push("Tested")
      if (!statuses.includes("Non Tested")) statuses.push("Non Tested")
      setStatusOptions(statuses)

      const testedByOpts = [...new Set((masterData || []).map((row: any) => String(row["Tested by"] || "")).filter(Boolean))]
      setTestedByOptions(testedByOpts)
    } catch (err: any) {
      console.error("Error in loadAllData:", err)
      setError(`Failed to load data: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAllData()
  }, [loadAllData])

  const handleFormChange = (field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
    if (formErrors[field]) {
      setFormErrors((prev) => ({ ...prev, [field]: null }))
    }
  }

  const validateForm = () => {
    const errors: Record<string, string | null> = {}
    if (!formData.testStatus) errors.testStatus = "Status is required."
    
    if (formData.testStatus !== "Non Tested") {
      if (!formData.dateOfTest) errors.dateOfTest = "Date of Test is required."
      if (!formData.testedBy) errors.testedBy = "Tested By is required."
      if (!formData.bdAt110 || !String(formData.bdAt110).trim()) {
        errors.bdAt110 = "BD at 110°C is required."
      }
      if (!formData.ccsAt100 || !String(formData.ccsAt100).trim()) {
        errors.ccsAt100 = "CCS at 100°C is required."
      }
      if (!formData.bdAt1100 || !String(formData.bdAt1100).trim()) {
        errors.bdAt1100 = "BD at 1100°C is required."
      }
      if (!formData.ccsAt1100 || !String(formData.ccsAt1100).trim()) {
        errors.ccsAt1100 = "CCS at 1100°C is required."
      }
      if (!formData.plcAt1100 || !String(formData.plcAt1100).trim()) {
        errors.plcAt1100 = "PLC at 1100°C is required."
      }
    } else {
      if (!formData.remarks || !formData.remarks.trim()) {
        errors.remarks = "Remark is required for Non Tested."
      }
    }
    
    setFormErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleOpenLabTesting = (test: ProductionItem) => {
    setSelectedTest(test)
    setFormData(initialFormState)
    setFormErrors({})
    setIsDialogOpen(true)
  }

  const handleSaveLabTest = async () => {
    if (!validateForm() || !selectedTest) return

    setIsSubmitting(true)
    try {
      const now = new Date().toISOString()
      const isNonTested = formData.testStatus === "Non Tested"
      const todayStr = format(new Date(), "yyyy-MM-dd")
      const payload: any = {
        "Actual2": now,
        "Status3": formData.testStatus,
        // Skip Chemical Test and Management Approval. Go straight to Costing (Planned8).
        "Actual3": todayStr,
        "Actual4": todayStr,
        "Actual5": todayStr,
        "Actual6": todayStr,
        "Actual7": todayStr,
      }

      if (!isNonTested) {
        payload["TestedBy2"] = formData.testedBy
        payload["DateOfTest2"] = format(formData.dateOfTest, "yyyy-MM-dd")
        payload["BDAt110C"] = formData.bdAt110
        payload["CCSAt100C"] = formData.ccsAt100
        payload["BDAt1100C"] = formData.bdAt1100
        payload["CCSAt1100C"] = formData.ccsAt1100
        payload["PLCAt1100C"] = formData.plcAt1100
        payload["Remarks2"] = null
      } else {
        payload["TestedBy2"] = null
        payload["DateOfTest2"] = null
        payload["BDAt110C"] = null
        payload["CCSAt100C"] = null
        payload["BDAt1100C"] = null
        payload["CCSAt1100C"] = null
        payload["PLCAt1100C"] = null
        payload["Remarks2"] = formData.remarks
      }

      const { error: updateErr } = await supabase
        .from(ACTUAL_PRODUCTION_TABLE)
        .update(payload)
        .eq("id", selectedTest.id)

      if (updateErr) throw updateErr

      alert("Lab Test 2 data saved successfully!")
      setIsDialogOpen(false)
      await loadAllData()
    } catch (err: any) {
      setError(err.message)
      alert(`Error: ${err.message}`)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleToggleColumn = (tab: string, dataKey: string, checked: boolean) => {
    const setter = tab === "pending" ? setVisiblePendingColumns : setVisibleHistoryColumns
    setter((prev) => ({ ...prev, [dataKey]: checked }))
  }

  const handleSelectAllColumns = (tab: string, columnsMeta: any[], checked: boolean) => {
    const newVisibility: Record<string, boolean> = {}
    columnsMeta.forEach((col: any) => {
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

  const renderRawMaterials = (materials: RawMaterial[]) => {
    if (!materials || materials.length === 0) return "-"

    return (
      <Button
        variant="outline"
        size="sm"
        className="h-7 text-xs bg-transparent"
        onClick={() => setViewingMaterials(materials)}
      >
        <Eye className="h-3.5 w-3.5 mr-1.5" />
        View ({materials.length})
      </Button>
    )
  }

  const ColumnToggler = ({ tab, columnsMeta }: { tab: string; columnsMeta: any[] }) => (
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
              .filter((col: any) => col.toggleable)
              .map((col: any) => (
                <div key={`toggle-${tab}-${col.dataKey}`} className="flex items-center space-x-2">
                  <Checkbox
                    id={`toggle-${tab}-${col.dataKey}`}
                    checked={
                      tab === "pending" ? !!visiblePendingColumns[col.dataKey] : !!visibleHistoryColumns[col.dataKey]
                    }
                    onCheckedChange={(checked) => handleToggleColumn(tab, col.dataKey, Boolean(checked))}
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

  if (loading)
    return (
      <div className="flex justify-center items-center h-screen">
        <Loader2 className="h-12 w-12 animate-spin text-olive-600" />
        <p className="ml-4 text-lg">Loading Lab Test Data...</p>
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
    <div className="space-y-6 p-4 md:p-6 bg-white min-h-screen">
      <Card className="shadow-md border-none">
        <CardHeader className="bg-gradient-to-r from-olive-50 to-olive-100 rounded-t-lg">
          <CardTitle className="flex items-center gap-2 text-gray-800">
            <TestTube2 className="h-6 w-6 text-olive-600" />
            Lab Test 2
          </CardTitle>
          <CardDescription className="text-gray-700">
            Perform Physical Test 2 for items where Test 1 is complete.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 lg:p-8">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <div className="flex flex-col gap-4 mb-6">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <TabsList className="grid w-full lg:w-[450px] grid-cols-2 mb-0 shrink-0">
                  <TabsTrigger value="pending" className="flex items-center gap-2">
                    <TestTube2 className="h-4 w-4" /> Pending Tests
                    <Badge variant="secondary" className="ml-1.5 px-1.5 py-0.5 text-xs">
                      {filteredPending.length}
                    </Badge>
                  </TabsTrigger>
                  <TabsTrigger value="history" className="flex items-center gap-2">
                    <History className="h-4 w-4" /> Test History
                    <Badge variant="secondary" className="ml-1.5 px-1.5 py-0.5 text-xs">
                      {filteredHistory.length}
                    </Badge>
                  </TabsTrigger>
                </TabsList>

                <div className="text-sm font-semibold text-slate-700 lg:text-right">
                  Total Quantity:{" "}
                  <span className="text-olive-700">
                    {(activeTab === "pending"
                      ? pendingTotalQty
                      : historyTotalQty
                    ).toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 w-full bg-slate-50/50 p-3 rounded-xl border border-slate-100 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <span className="text-xs text-muted-foreground font-semibold whitespace-nowrap">From:</span>
                    <Input
                      type="date"
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                      className="w-full sm:w-[130px] h-8 text-xs focus-visible:ring-olive-500 bg-white"
                    />
                  </div>
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <span className="text-xs text-muted-foreground font-semibold whitespace-nowrap">To:</span>
                    <Input
                      type="date"
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                      className="w-full sm:w-[130px] h-8 text-xs focus-visible:ring-olive-500 bg-white"
                    />
                  </div>
                  {(fromDate || toDate) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setFromDate("")
                        setToDate("")
                      }}
                      className="h-8 px-2 text-xs text-red-500 hover:text-red-700 hover:bg-red-50 rounded shrink-0 self-end sm:self-auto"
                    >
                      Clear Date
                    </Button>
                  )}
                </div>
                <div className="w-[180px]">
                  <Select value={productFilter} onValueChange={setProductFilter}>
                    <SelectTrigger className="h-8 text-xs bg-white focus-visible:ring-olive-500">
                      <SelectValue placeholder="All Products" />
                    </SelectTrigger>
                    <SelectContent className="max-h-60">
                      <SelectItem value="all">All Products</SelectItem>
                      {uniqueProductsForFilter.map((p) => (
                        <SelectItem key={p} value={p}>
                          {p}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="relative w-full sm:w-[200px]">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Search tests..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 h-8 text-xs focus-visible:ring-olive-500"
                  />
                </div>
                <div className="ml-auto">
                  <Button
                    onClick={handleExportPDF}
                    className="bg-olive-600 hover:bg-olive-700 text-white text-xs h-8 px-3 gap-1.5"
                  >
                    <FileDown className="h-4 w-4" />
                    Export PDF
                  </Button>
                </div>
              </div>
            </div>

            <TabsContent value="pending">
              <Card className="shadow-sm border border-border">
                <CardHeader className="py-3 px-4 bg-olive-50 rounded-md p-2">
                  <div className="flex justify-between items-center">
                    <CardTitle className="text-md font-semibold text-foreground">
                      <TestTube2 className="h-5 w-5 text-primary mr-2" />
                      Pending Items ({filteredPending.length})
                    </CardTitle>
                    <ColumnToggler tab="pending" columnsMeta={PENDING_COLUMNS_META} />
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-muted/50">
                        <TableRow>
                          {visiblePendingColumnsMeta.map((col) => (
                            <TableHead key={col.dataKey}>{col.header}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredPending.length > 0 ? (
                          filteredPending.map((test, index) => (
                            <TableRow key={`${test.jobCardNo}-${index}`} className="hover:bg-olive-50/50">
                              {visiblePendingColumnsMeta.map((col) => (
                                <TableCell key={col.dataKey} className="whitespace-nowrap text-sm py-2 px-3">
                                  {col.dataKey === "actionColumn" ? (
                                    <Button
                                      size="sm"
                                      onClick={() => handleOpenLabTesting(test)}
                                      className="bg-olive-600 text-white hover:bg-olive-700"
                                    >
                                      <TestTube2 className="mr-2 h-4 w-4" />
                                      Perform Test 2
                                    </Button>
                                  ) : col.dataKey === "labTest1Status" ? (
                                    <Badge variant={test.labTest1Status === "Accepted" ? "default" : "destructive"}>
                                      {test.labTest1Status}
                                    </Badge>
                                  ) : col.dataKey === "rawMaterials" ? (
                                    renderRawMaterials(test.rawMaterials)
                                  ) : col.dataKey === "machineHours" ? (
                                    formatMachineHours(test[col.dataKey as keyof ProductionItem])
                                  ) : (
                                    (test as any)[col.dataKey] || "-"
                                  )}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))
                        ) : (
                          <TableRow>
                            <TableCell colSpan={visiblePendingColumnsMeta.length} className="h-48">
                              <div className="flex flex-col items-center justify-center text-center border-2 border-dashed border-olive-200/50 bg-olive-50/50 rounded-lg mx-4 my-4 flex-1">
                                <TestTube2 className="h-12 w-12 text-olive-500 mb-3" />
                                <p className="font-medium text-foreground">No Pending Tests</p>
                                <p className="text-sm text-muted-foreground">All required tests have been completed.</p>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="history">
              <Card className="shadow-sm border border-border">
                <CardHeader className="py-3 px-4 bg-olive-50 rounded-md p-2">
                  <div className="flex justify-between items-center">
                    <CardTitle className="text-md font-semibold text-foreground">
                      <History className="h-5 w-5 text-primary mr-2" />
                      History Items ({filteredHistory.length})
                    </CardTitle>
                    <ColumnToggler tab="history" columnsMeta={HISTORY_COLUMNS_META} />
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-muted/50">
                        <TableRow>
                          {visibleHistoryColumnsMeta.map((col) => (
                            <TableHead key={col.dataKey}>{col.header}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredHistory.length > 0 ? (
                          filteredHistory.map((test, index) => (
                            <TableRow key={`${test.jobCardNo}-${index}`} className="hover:bg-olive-50/50">
                              {visibleHistoryColumnsMeta.map((col) => (
                                <TableCell key={col.dataKey} className="whitespace-nowrap text-sm py-2 px-3">
                                  {col.dataKey === "test2Status" ? (
                                    <Badge variant={test.test2Status === "Pass" || test.test2Status === "Tested" ? "default" : "destructive"}>
                                      {test.test2Status}
                                    </Badge>
                                  ) : col.dataKey === "test1Status" ? (
                                    <Badge variant={test.test1Status === "Accepted" || test.test1Status === "Tested" ? "default" : "destructive"}>
                                      {test.test1Status}
                                    </Badge>
                                  ) : (
                                    (test as any)[col.dataKey] || "-"
                                  )}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))
                        ) : (
                          <TableRow>
                            <TableCell colSpan={visibleHistoryColumnsMeta.length} className="h-48">
                              <div className="flex flex-col items-center justify-center text-center border-2 border-dashed border-olive-200/50 bg-olive-50/50 rounded-lg mx-4 my-4 flex-1">
                                <History className="h-12 w-12 text-olive-500 mb-3" />
                                <p className="font-medium text-foreground">No Test History</p>
                                <p className="text-sm text-muted-foreground">
                                  Completed test records will appear here.
                                </p>
                              </div>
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

      <Dialog open={!!viewingMaterials} onOpenChange={(isOpen) => !isOpen && setViewingMaterials(null)}>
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
                {viewingMaterials?.map((material, index) => (
                  <TableRow key={index}>
                    <TableCell>{material.name}</TableCell>
                    <TableCell className="text-right">{material.quantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Physical Test 2 Details for JC: {selectedTest?.jobCardNo}</DialogTitle>
            <DialogDescription>Fill out the test results below. Fields with * are required.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleSaveLabTest()
            }}
            className="space-y-4 pt-4"
          >
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 p-4 border rounded-lg bg-muted/50 text-xs">
              <div>
                <Label className="text-[10px] text-muted-foreground uppercase font-bold">DO No.</Label>
                <p className="font-semibold">{selectedTest?.deliveryOrderNo}</p>
              </div>
              <div>
                <Label className="text-[10px] text-muted-foreground uppercase font-bold">Product</Label>
                <p className="font-semibold">{selectedTest?.productName}</p>
              </div>
              <div>
                <Label className="text-[10px] text-muted-foreground uppercase font-bold">Test 1 Status</Label>
                <p className="font-semibold">{selectedTest?.labTest1Status}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Test Status *</Label>
                <Select value={formData.testStatus} onValueChange={(v) => handleFormChange("testStatus", v)}>
                  <SelectTrigger className={formErrors.testStatus ? "border-red-500" : ""}>
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formErrors.testStatus && <p className="text-xs text-red-500">{formErrors.testStatus}</p>}
              </div>

              {formData.testStatus === "Non Tested" && (
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="remarks">Remarks *</Label>
                  <Input
                    id="remarks"
                    placeholder="Enter reason for not testing..."
                    value={formData.remarks || ""}
                    onChange={(e) => handleFormChange("remarks", e.target.value)}
                    className={formErrors.remarks ? "border-red-500" : ""}
                  />
                  {formErrors.remarks && <p className="text-xs text-red-500">{formErrors.remarks}</p>}
                </div>
              )}

              {formData.testStatus !== "Non Tested" && (
                <>
                  <div className="space-y-2">
                    <Label>Date of Test *</Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          variant={"outline"}
                          className={cn(
                            "w-full justify-start text-left font-normal",
                            !formData.dateOfTest && "text-muted-foreground",
                            formErrors.dateOfTest && "border-red-500",
                          )}
                        >
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {formData.dateOfTest ? format(formData.dateOfTest, "PPP") : <span>Pick a date</span>}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0">
                        <Calendar
                          mode="single"
                          selected={formData.dateOfTest}
                          onSelect={(date) => date && handleFormChange("dateOfTest", date)}
                          initialFocus
                        />
                      </PopoverContent>
                    </Popover>
                    {formErrors.dateOfTest && <p className="text-xs text-red-500">{formErrors.dateOfTest}</p>}
                  </div>

                  <div className="space-y-2">
                    <Label>Tested By *</Label>
                    <Select value={formData.testedBy} onValueChange={(v) => handleFormChange("testedBy", v)}>
                      <SelectTrigger className={formErrors.testedBy ? "border-red-500" : ""}>
                        <SelectValue placeholder="Select technician" />
                      </SelectTrigger>
                      <SelectContent>
                        {testedByOptions.map((opt) => (
                          <SelectItem key={opt} value={opt}>
                            {opt}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {formErrors.testedBy && <p className="text-xs text-red-500">{formErrors.testedBy}</p>}
                  </div>
                </>
              )}
            </div>

            {formData.testStatus !== "Non Tested" && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 border-t pt-4">
                <div className="space-y-2">
                  <Label htmlFor="bdAt110">BD at 110°C *</Label>
                  <Input
                    id="bdAt110"
                    placeholder="Enter value"
                    value={formData.bdAt110}
                    onChange={(e) => handleFormChange("bdAt110", e.target.value)}
                    className={formErrors.bdAt110 ? "border-red-500" : ""}
                  />
                  {formErrors.bdAt110 && <p className="text-xs text-red-500">{formErrors.bdAt110}</p>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ccsAt100">CCS at 100°C *</Label>
                  <Input
                    id="ccsAt100"
                    placeholder="Enter value"
                    value={formData.ccsAt100}
                    onChange={(e) => handleFormChange("ccsAt100", e.target.value)}
                    className={formErrors.ccsAt100 ? "border-red-500" : ""}
                  />
                  {formErrors.ccsAt100 && <p className="text-xs text-red-500">{formErrors.ccsAt100}</p>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bdAt1100">BD at 1100°C *</Label>
                  <Input
                    id="bdAt1100"
                    placeholder="Enter value"
                    value={formData.bdAt1100}
                    onChange={(e) => handleFormChange("bdAt1100", e.target.value)}
                    className={formErrors.bdAt1100 ? "border-red-500" : ""}
                  />
                  {formErrors.bdAt1100 && <p className="text-xs text-red-500">{formErrors.bdAt1100}</p>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ccsAt1100">CCS at 1100°C *</Label>
                  <Input
                    id="ccsAt1100"
                    placeholder="Enter value"
                    value={formData.ccsAt1100}
                    onChange={(e) => handleFormChange("ccsAt1100", e.target.value)}
                    className={formErrors.ccsAt1100 ? "border-red-500" : ""}
                  />
                  {formErrors.ccsAt1100 && <p className="text-xs text-red-500">{formErrors.ccsAt1100}</p>}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="plcAt1100">PLC at 1100°C *</Label>
                  <Input
                    id="plcAt1100"
                    placeholder="Enter value"
                    value={formData.plcAt1100}
                    onChange={(e) => handleFormChange("plcAt1100", e.target.value)}
                    className={formErrors.plcAt1100 ? "border-red-500" : ""}
                  />
                  {formErrors.plcAt1100 && <p className="text-xs text-red-500">{formErrors.plcAt1100}</p>}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-6">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" className="bg-olive-600 hover:bg-olive-700 text-white" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  "Save Test Results"
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
