# Prompt

Sites PR 24 (2026-11-29): docs review finding M7. A hook call that arrived
while a check ran kept the time of the request that check served; the check
then stored its own start time, later than that, and no check was due. A
`maxCaptures` sent with the call was cleared too. Three docs pages promise
"A check always runs after the last call".
