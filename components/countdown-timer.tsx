"use client"

import { useState, useEffect, useRef } from "react"
import { Clock } from "lucide-react"
import { Badge } from "@/components/ui/badge"

interface CountdownTimerProps {
  endTime: Date | string
  onExpire?: () => void
  showIcon?: boolean
  className?: string
}

export function CountdownTimer({ endTime, onExpire, showIcon = true, className = "" }: CountdownTimerProps) {
  const [timeLeft, setTimeLeft] = useState<string>("")
  const [isExpired, setIsExpired] = useState(false)

  useEffect(() => {
    const calculateTimeLeft = () => {
      const now = new Date().getTime()
      const end = new Date(endTime).getTime()
      const diff = end - now

      if (diff <= 0) {
        setIsExpired(true)
        setTimeLeft("已结束")
        if (onExpire) onExpire()
        return
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24))
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))
      const seconds = Math.floor((diff % (1000 * 60)) / 1000)

      if (days > 0) {
        setTimeLeft(`${days}天 ${hours}小时 ${minutes}分钟`)
      } else if (hours > 0) {
        setTimeLeft(`${hours}小时 ${minutes}分钟 ${seconds}秒`)
      } else if (minutes > 0) {
        setTimeLeft(`${minutes}分钟 ${seconds}秒`)
      } else {
        setTimeLeft(`${seconds}秒`)
      }
    }

    calculateTimeLeft()
    const interval = setInterval(calculateTimeLeft, 1000)

    return () => clearInterval(interval)
  }, [endTime, onExpire])

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {showIcon && <Clock className={`h-4 w-4 ${isExpired ? "text-muted-foreground" : "text-accent"}`} />}
      <span className={`font-medium ${isExpired ? "text-muted-foreground" : ""}`}>{timeLeft}</span>
    </div>
  )
}

export function CountdownBadge({ endTime, className = "" }: { endTime: Date | string; className?: string }) {
  const [timeLeft, setTimeLeft] = useState<string>("")
  const [isUrgent, setIsUrgent] = useState(false)
  const [isExpired, setIsExpired] = useState(false)

  useEffect(() => {
    const calculateTimeLeft = () => {
      const now = new Date().getTime()
      const end = new Date(endTime).getTime()
      const diff = end - now

      if (diff <= 0) {
        setIsExpired(true)
        setTimeLeft("已结束")
        return
      }

      const hours = Math.floor(diff / (1000 * 60 * 60))
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))

      setIsUrgent(hours < 24)

      if (hours > 24) {
        const days = Math.floor(hours / 24)
        setTimeLeft(`${days}天`)
      } else if (hours > 0) {
        setTimeLeft(`${hours}小时`)
      } else {
        setTimeLeft(`${minutes}分钟`)
      }
    }

    calculateTimeLeft()
    const interval = setInterval(calculateTimeLeft, 1000)

    return () => clearInterval(interval)
  }, [endTime])

  return (
    <Badge
      variant={isExpired ? "secondary" : isUrgent ? "destructive" : "default"}
      className={`${isUrgent && !isExpired ? "bg-orange-500 hover:bg-orange-600" : ""} ${className}`}
    >
      <Clock className="h-3 w-3 mr-1" />
      {timeLeft}
    </Badge>
  )
}
