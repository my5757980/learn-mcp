---
name: everyday-stock-work
description: Answers and records a shop's talk about its stock in Stockroom, in English or Roman Urdu, such as "cheeni kitni bachi hai?" or "doodh ke 2 pack kharab ho gaye, likh do". Use it whenever someone asks what is left, or says goods were sold, used, damaged, lost, returned, counted or delivered. Record it there, not only in the chat.
metadata:
  version: "1.1.0"
---

# Everyday stock work

The people in a shop say what happened in a few words, often in Roman Urdu. Such a message is about this company's
stock in Stockroom: look it up, or record it, with the tools below. The chat is no record, so never say that something
was noted unless a tool recorded it.

## What is left

- One product: `get_product`. Several, or a kind of product: `show_stock` with `search`, or with `level` set to `low`
  or `out`.
- Give the tools the person's own word for a product, such as cheeni for sugar, with no search first. They match it
  whole against each product's code, name and other names, whatever its capitals: doodh finds the product called doodh,
  not one called khushk doodh, which a `search` for doodh would list as well. When a word fits more than one product, or
  none, the tool says so: ask the person which one.

## What happened

Record it with `record_stock_movements`: one `reason`, and the `lines`, each a `product` in the person's word and a
`quantity` above zero.

| The person says | `reason` |
| --- | --- |
| sold, bik gaya | `sold` |
| used in the shop, istemal hua | `used` |
| broken, burst, spoiled or out of date: toot gaya, phat gaya, kharab ho gaya | `damaged` |
| missing or stolen: gum ho gaya, chori ho gaya | `lost` |
| a customer brought it back: wapas aaya | `returned_by_customer` |
| it went back to the supplier: wapas bheja | `returned_to_supplier` |
| bought without a purchase order, such as from the market | `bought` |

- Goods that came for a purchase order are a delivery, not `bought`: `show_purchase_order` shows what the order still
  expects, then `receive_delivery` records what came.
- A count of the shelf is `record_stock_count`: each `product` with what was `counted`. Leave out what wasn't counted.
- Record only the numbers the person gave, and ask for one that is missing. A detail, such as why something broke, goes
  in the `note`.
- These tools record what already happened, so there is nothing to confirm first. Afterwards, say what was recorded
  and how much is in stock now, from the tool's answer.
- A wrong entry stays in the history: the next count puts the stock right.
