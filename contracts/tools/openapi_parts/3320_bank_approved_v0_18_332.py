# Runs inside tools/gen_openapi.py in name order with its globals (rule 25 split). v0.18.332: money leaves to a driver only
# while his bank is approved (contract.json#driverBankDetails.approvedBank).
_o = PATHS["/admin/payouts/{payoutId}/paid"]["post"]
_o["description"] = _o.get("description", "") + " v0.18.332 (contract.json#driverBankDetails.approvedBank): " + C["driverBankDetails"]["approvedBank"]["markPaidByHand"]
