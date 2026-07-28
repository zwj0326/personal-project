"use client"

import { AlertCircle, XCircle, RefreshCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

interface ErrorMessageProps {
  title?: string
  message: string
  onRetry?: () => void
  variant?: "default" | "destructive"
}

export function ErrorMessage({ title = "出错了", message, onRetry, variant = "destructive" }: ErrorMessageProps) {
  return (
    <Card className={`border-${variant === "destructive" ? "destructive" : "border"} bg-card`}>
      <CardContent className="p-6 text-center">
        <div className="flex justify-center mb-4">
          {variant === "destructive" ? (
            <XCircle className="h-12 w-12 text-destructive" />
          ) : (
            <AlertCircle className="h-12 w-12 text-muted-foreground" />
          )}
        </div>
        <h3 className="text-lg font-semibold mb-2">{title}</h3>
        <p className="text-muted-foreground mb-4">{message}</p>
        {onRetry && (
          <Button onClick={onRetry} variant="outline" className="gap-2 bg-transparent">
            <RefreshCcw className="h-4 w-4" />
            重试
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

export function InlineError({ message }: { message: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 p-3 rounded-lg border border-destructive/20">
      <AlertCircle className="h-4 w-4 flex-shrink-0" />
      <span>{message}</span>
    </div>
  )
}
