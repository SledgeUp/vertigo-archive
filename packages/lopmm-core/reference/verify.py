"""Independent Decimal oracle for test vectors, not deployable pricing code.

Uses log target/old-quote ratios to derive buy-only deltas, rather than the TS
implementation's own-block subtraction. Standard library only; Python >=3.11.
"""
from decimal import Decimal, localcontext, ROUND_CEILING, ROUND_FLOOR
from itertools import combinations
import json, sys

WAD = Decimal(10) ** 18
TOKEN = Decimal(10) ** 6
TOLERANCE = Decimal('1e-9')
ZERO = Decimal('1e-45')

def sets(ids):
    return sorted((s for n in range(1,len(ids)+1) for s in combinations(ids,n)), key=lambda s:(len(s),sum(1<<i for i in s)))

def pattern(ids,p,subset):
    bits = dict(zip(ids,format(p,f'0{len(ids)}b')))
    return int(''.join(bits[i] for i in subset),2)

def ids_for(mask,events):
    return tuple(i for i in range(events) if mask & (1<<i))

def verify(payload):
    blocks = {}
    maximum_cost_error = Decimal(0)
    maximum_share_error = Decimal(0)
    maximum_quote_error = Decimal(0)
    b = Decimal(1)
    for index,case in enumerate(payload['cases']):
        if case.get('reset'):
            blocks = {}
            b = Decimal(case['liquidityWad']) / WAD
        ids = ids_for(case['mask'],case['eventCount'])
        target = [Decimal(x)/WAD for x in case['targetWad']]
        def quote(s):
            q = [sum((values[pattern(s,p,t)] for t,values in blocks.items() if set(t).issubset(s)),Decimal(0)) for p in range(1<<len(s))]
            offset = max(q)
            weights = [((x-offset)/b).exp() for x in q]
            denominator = sum(weights)
            return [x/denominator for x in weights]
        steps = []
        for subset in sets(ids):
            marginal = [Decimal(0)]*(1<<len(subset))
            for p,value in enumerate(target): marginal[pattern(ids,p,subset)] += value
            before = quote(subset)
            ratios = [b*(want/old).ln() for want,old in zip(marginal,before)]
            minimum = min(ratios)
            delta = [x-minimum for x in ratios]
            delta = [Decimal(0) if abs(x)<ZERO else x for x in delta]
            cost = b*sum((prob*(change/b).exp() for prob,change in zip(before,delta)),Decimal(0)).ln()
            if abs(cost)<ZERO: cost = Decimal(0)
            old = blocks.get(subset,[Decimal(0)]*len(delta))
            updated = [x+y for x,y in zip(old,delta)]
            offset = min(updated)
            blocks[subset] = [x-offset for x in updated]
            steps.append((subset,cost,delta))
        cost = sum((step[1] for step in steps),Decimal(0))
        actual = case['actual']
        cost_error = abs(cost-Decimal(actual['costWad'])/WAD)
        maximum_cost_error = max(maximum_cost_error,cost_error)
        assert cost_error<TOLERANCE,(index,'cost',str(cost_error))
        assert len(steps)==len(actual['subtrades'])
        for (subset,step_cost,deltas),step in zip(steps,actual['subtrades']):
            assert sum(1<<i for i in subset)==step['mask']
            assert abs(step_cost-Decimal(step['costWad'])/WAD)<TOLERANCE
            for expected,issued in zip(deltas,step['deltasWad']):
                error = abs(expected-Decimal(issued)/WAD)
                maximum_share_error = max(maximum_share_error,error)
                assert error<TOLERANCE,(index,'shares',str(error))
        premium = int((cost*TOKEN).to_integral_value(rounding=ROUND_CEILING))
        fee = (premium*int(case['feeBps'])+9999)//10000
        assert premium==int(actual['premiumUsdc']),(index,'rounded premium',premium,actual['premiumUsdc'])
        assert fee==int(actual['feeUsdc']),(index,'rounded fee')
        for p,row in enumerate(actual['payoutTable']):
            payout = sum((deltas[pattern(ids,p,s)] for s,_,deltas in steps),Decimal(0))
            assert abs(payout-Decimal(row['payoutWad'])/WAD)<TOLERANCE
            expected = int((payout*TOKEN).to_integral_value(rounding=ROUND_FLOOR))
            assert expected==int(row['payoutUsdc']),(index,'rounded payout',expected,row['payoutUsdc'])
        for expected,observed in zip(quote(ids),actual['quoteAfter']):
            error=abs(expected-Decimal(observed)/WAD)
            maximum_quote_error=max(maximum_quote_error,error)
            assert error<TOLERANCE,(index,'quote',str(error))
    return {'cases':len(payload['cases']),'seed':payload['seed'],'precision':70,
            'maxCostError':str(maximum_cost_error),'maxShareError':str(maximum_share_error),
            'maxQuoteError':str(maximum_quote_error),'roundedPaymentsAndPayouts':'identical',
            'comparison':'TypeScript WAD versus independent Python Decimal; not Solidity parity'}

with localcontext() as ctx:
    ctx.prec=70
    print(json.dumps(verify(json.load(sys.stdin))))
