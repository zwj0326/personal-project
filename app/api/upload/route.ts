import { type NextRequest, NextResponse } from "next/server"
import { ProxyAgent } from "undici"

/**
 * POST：multipart 上传文件到 Pinata，返回 IPFS CID（拍品图、凭证等）
 */
export async function POST(request: NextRequest) {
  try {
    const data = await request.formData()
    const file: File | null = data.get("file") as unknown as File

    if (!file) {
      return NextResponse.json({ success: false, error: "No file provided" }, { status: 400 })
    }

    const pinataJWT = process.env.PINATA_JWT

    if (!pinataJWT) {
      return NextResponse.json(
        { success: false, error: "Pinata configuration missing" },
        { status: 500 }
      )
    }

    const formData = new FormData()
    formData.append("file", file)
    
    const metadata = JSON.stringify({
      name: file.name,
    })
    formData.append("pinataMetadata", metadata)
    
    const options = JSON.stringify({
      cidVersion: 0,
    })
    formData.append("pinataOptions", options)

    const fetchOptions: any = {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pinataJWT}`,
      },
      body: formData,
    }

    const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY
    if (proxyUrl) {
      console.log(`Using proxy: ${proxyUrl}`)
      fetchOptions.dispatcher = new ProxyAgent(proxyUrl)
    }

    const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", fetchOptions)

    const resData = await res.json()

    if (!res.ok) {
        console.error("Pinata upload error:", resData)
        return NextResponse.json({ success: false, error: resData.error || "Pinata upload failed" }, { status: 500 })
    }

    return NextResponse.json({ success: true, ipfsHash: resData.IpfsHash })
  } catch (error) {
    console.error("Upload error:", error)
    return NextResponse.json({ success: false, error: "Upload failed" }, { status: 500 })
  }
}
