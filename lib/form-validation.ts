/** 创建拍卖表单等的前端校验结果 */
export interface ValidationResult {
  isValid: boolean
  errors: Record<string, string>
}

/** 校验拍卖基础字段（名称、描述、类别、起拍价） */
export function validateAuctionForm(data: {
  name: string
  description: string
  category: string
  startingPrice: string
}): ValidationResult {
  const errors: Record<string, string> = {}

  if (!data.name || data.name.trim().length < 3) {
    errors.name = "项目名称至少需要3个字符"
  }

  if (!data.description || data.description.trim().length < 10) {
    errors.description = "项目描述至少需要10个字符"
  }

  if (!data.category) {
    errors.category = "请选择拍品类别"
  }

  if (!data.startingPrice) {
    errors.startingPrice = "请输入起拍价"
  } else {
    const price = Number.parseFloat(data.startingPrice)
    if (isNaN(price) || price <= 0) {
      errors.startingPrice = "起拍价必须大于0"
    } else if (price < 0.01) {
      errors.startingPrice = "起拍价不能低于0.01 ETH"
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  }
}

/** 校验出价相对起拍价（明文出价场景；盲拍链上另有合约规则） */
export function validateBidAmount(bidAmount: string, startingPrice: string): ValidationResult {
  const errors: Record<string, string> = {}

  if (!bidAmount) {
    errors.bidAmount = "请输入出价金额"
    return { isValid: false, errors }
  }

  const bid = Number.parseFloat(bidAmount)
  const starting = Number.parseFloat(startingPrice)

  if (isNaN(bid)) {
    errors.bidAmount = "请输入有效的金额"
  } else if (bid <= 0) {
    errors.bidAmount = "出价必须大于0"
  } else if (bid < starting) {
    errors.bidAmount = `出价不能低于起拍价 ${starting} ETH`
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  }
}
