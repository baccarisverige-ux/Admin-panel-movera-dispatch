# Runs inside tools/gen_openapi.py in name order with its globals (rule 25 split). v0.18.265: the optional quick replies
# the admin may add to a country's list (contract.json#chat.quickReplies.optional). Only added: a description.
_OPT = C["chat"]["quickReplies"]["optional"]
_qr = S["ChatSettings"]["properties"]["quickReplies"]
_qr["description"] = _qr["description"] + " v0.18.265: " + _OPT["note"] + " Optional driver entries: " + ", ".join(
    "%s (%s)" % (x["id"], x["text"]["en"]) for x in _OPT["driver"]) + "."
