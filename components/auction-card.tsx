import Link from "next/link"
import Image from "next/image"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Clock, TrendingUp } from "lucide-react"
import type { AuctionDB } from "@/lib/db-types"
import { TOKEN_SYMBOL } from "@/lib/web3-context"
import { getIpfsUrl } from "@/lib/utils"
import { useEffect, useState } from "react"

interface AuctionCardProps {
  auction: AuctionDB
}

export function AuctionCard({ auction }: AuctionCardProps) {
  const [timeRemaining, setTimeRemaining] = useState<string>("")

  useEffect(() => {
    const updateTime = () => {
      const now = new Date()
      const diff = new Date(auction.bid_period_end).getTime() - now.getTime()

      if (diff <= 0) {
        setTimeRemaining("已结束")
        return
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24))
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))

      if (days > 0) setTimeRemaining(`${days}天 ${hours}小时`)
      else if (hours > 0) setTimeRemaining(`${hours}小时 ${minutes}分钟`)
      else setTimeRemaining(`${minutes}分钟`)
    }

    updateTime()
    const interval = setInterval(updateTime, 60000) // Update every minute

    return () => clearInterval(interval)
  }, [auction.bid_period_end])

  return (
    <Card className="overflow-hidden border-border bg-card hover:shadow-xl transition-all duration-300 group hover:-translate-y-1">
      <Link href={`/auctions/${auction.id}`}>
        <div className="relative aspect-square overflow-hidden bg-muted">
          <Image
            src={getIpfsUrl(auction.ipfs_hash)}
            alt={auction.title}
            fill
            className="object-cover transition-transform duration-300 group-hover:scale-105"
            unoptimized
          />
          <div className="absolute top-3 right-3">
            <Badge
              variant={["bidding", "revealing"].includes(auction.status) ? "default" : "secondary"}
              className={["bidding", "revealing"].includes(auction.status) ? "bg-accent text-accent-foreground" : ""}
            >
              {auction.status === "bidding"
                ? "进行中"
                : auction.status === "revealing"
                ? "揭示期"
                : auction.status === "pending"
                ? "即将开始"
                : "已结束"}
            </Badge>
          </div>
        </div>
      </Link>
      <CardContent className="p-4">
        <Link href={`/auctions/${auction.id}`}>
          <div className="mb-3">
            <div className="flex items-center gap-2 mb-2">
              <Badge variant="outline" className="text-xs">
                Blind Auction
              </Badge>
            </div>
            <h3 className="font-semibold text-lg mb-1 line-clamp-1 group-hover:text-accent transition-colors">
              {auction.title}
            </h3>
            <p className="text-sm text-muted-foreground line-clamp-2 leading-relaxed">{auction.description}</p>
          </div>
        </Link>
        <div className="flex items-center justify-between py-3 border-t border-border">
          <div>
            <p className="text-xs text-muted-foreground mb-1">起拍价</p>
            <div className="flex items-center gap-1">
              <TrendingUp className="h-4 w-4 text-accent" />
              <span className="font-bold text-lg">{auction.starting_price}</span>
              <span className="text-sm text-muted-foreground">{TOKEN_SYMBOL}</span>
            </div>
          </div>
          {["bidding", "revealing"].includes(auction.status) && (
            <div className="text-right">
              <p className="text-xs text-muted-foreground mb-1">剩余时间</p>
              <div className="flex items-center gap-1 text-sm font-medium">
                <Clock className="h-3.5 w-3.5" />
                {timeRemaining}
              </div>
            </div>
          )}
        </div>
      </CardContent>
      <CardFooter className="p-4 pt-0">
        <Button asChild className="w-full bg-accent hover:bg-accent/90">
          <Link href={`/auctions/${auction.id}`}>查看详情</Link>
        </Button>
      </CardFooter>
    </Card>
  )
}
