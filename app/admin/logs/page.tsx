"use client"

import { useEffect, useState } from "react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { toast } from "sonner"
import { Download } from "lucide-react"

type Log = {
  id: number
  admin_id: number | null
  admin_name: string | null
  module: string
  action: string
  details: string
  ip_address: string | null
  created_at: string
}

export default function LogsPage() {
  const [logs, setLogs] = useState<Log[]>([])
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  // Filters
  const [moduleFilter, setModuleFilter] = useState("ALL")
  const [actionFilter, setActionFilter] = useState("")
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")

  const loadLogs = async (p = 1) => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      params.append("page", p.toString())
      params.append("limit", "20")
      if (moduleFilter && moduleFilter !== "ALL") params.append("module", moduleFilter)
      if (actionFilter) params.append("action", actionFilter)
      if (startDate) params.append("start_date", startDate)
      if (endDate) params.append("end_date", endDate)

      const res = await fetch(`/api/admin/logs?${params.toString()}`)
      const data = await res.json()
      if (data.success) {
        setLogs(data.data.logs)
        setTotalPages(data.data.pagination.pages)
        setPage(data.data.pagination.page)
      } else {
        toast.error(data.error || "加载日志失败")
      }
    } catch (error) {
      console.error("Failed to load logs:", error)
      toast.error("加载日志出错")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadLogs(1)
  }, []) // Initial load

  const handleSearch = () => {
    loadLogs(1)
  }

  const handleExport = () => {
    // Simple CSV export
    const headers = ["ID", "管理员", "模块", "操作", "详情", "IP地址", "时间"]
    const csvContent = [
      headers.join(","),
      ...logs.map(log => [
        log.id,
        log.admin_name || "System",
        log.module,
        log.action,
        `"${JSON.stringify(log.details).replace(/"/g, '""')}"`, // Escape quotes
        log.ip_address || "-",
        new Date(log.created_at).toLocaleString()
      ].join(","))
    ].join("\n")

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.setAttribute("download", `system_logs_${new Date().toISOString().split('T')[0]}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex justify-between items-center">
            <span>系统日志</span>
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="mr-2 h-4 w-4" />
              导出当前页
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-6">
            <Select value={moduleFilter} onValueChange={setModuleFilter}>
              <SelectTrigger>
                <SelectValue placeholder="模块" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">全部模块</SelectItem>
                <SelectItem value="CONFIG">系统配置</SelectItem>
                <SelectItem value="AUTH">用户认证</SelectItem>
                <SelectItem value="AUCTION">拍卖管理</SelectItem>
                <SelectItem value="OPS">异常处理</SelectItem>
              </SelectContent>
            </Select>
            <Input 
              placeholder="操作类型" 
              value={actionFilter} 
              onChange={(e) => setActionFilter(e.target.value)} 
            />
            <Input 
              type="date" 
              value={startDate} 
              onChange={(e) => setStartDate(e.target.value)} 
            />
            <Input 
              type="date" 
              value={endDate} 
              onChange={(e) => setEndDate(e.target.value)} 
            />
            <Button onClick={handleSearch}>查询</Button>
          </div>

          <div className="rounded-md border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>管理员</TableHead>
                  <TableHead>模块</TableHead>
                  <TableHead>操作</TableHead>
                  <TableHead className="w-[300px]">详情</TableHead>
                  <TableHead>IP</TableHead>
                  <TableHead>时间</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-muted-foreground h-24">
                      暂无日志记录
                    </TableCell>
                  </TableRow>
                ) : (
                  logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell>{log.id}</TableCell>
                      <TableCell>{log.admin_name || "System"}</TableCell>
                      <TableCell>{log.module}</TableCell>
                      <TableCell>{log.action}</TableCell>
                      <TableCell className="font-mono text-xs">
                        <div className="max-h-[60px] overflow-y-auto whitespace-pre-wrap">
                          {JSON.stringify(log.details)}
                        </div>
                      </TableCell>
                      <TableCell>{log.ip_address || "-"}</TableCell>
                      <TableCell>{new Date(log.created_at).toLocaleString()}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-end space-x-2 py-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadLogs(page - 1)}
              disabled={page <= 1 || loading}
            >
              上一页
            </Button>
            <div className="text-sm text-muted-foreground">
              第 {page} 页 / 共 {totalPages} 页
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadLogs(page + 1)}
              disabled={page >= totalPages || loading}
            >
              下一页
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
