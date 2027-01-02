import unittest
from study import START, STEP, strategies, simulate, np

class Replay(unittest.TestCase):
    def setUp(self):
        self.k=np.tile([0.,100,100,100,100,1],(2560,1))
        self.k[:,0]=START+np.arange(len(self.k))*STEP
        self.sig=np.zeros(len(self.k))
        self.sig[2399:2401]=1
        self.funding=np.zeros(len(self.k))

    def trades(self):
        return list(simulate(self.k,self.funding,self.sig,np.ones(len(self.k)),4))

    def test_tie_and_next_open(self):
        self.k[2399,4]=90
        self.k[2400,2:4]=[103,98]
        trade=self.trades()[0]
        self.assertEqual(trade['entry'],100)
        self.assertEqual(trade['reason'],'both-stop')
        self.assertAlmostEqual(trade['netR'],-1-199*.0007)

    def test_nonoverlap_and_funding(self):
        self.funding[2401:]=.1
        trades=self.trades()
        self.assertEqual(len(trades),1)
        self.assertAlmostEqual(trades[0]['netR'],-.24)
        self.sig*=-1
        self.assertAlmostEqual(self.trades()[0]['netR'],-.04)

    def test_future_prices_do_not_change_signals_or_risk(self):
        self.k[:,1:5]+=np.random.default_rng(17).normal(size=(len(self.k),1))
        before=list(strategies(self.k))
        self.k[2471:,1:]*=3
        for (_,a,b,_),(_,c,d,_) in zip(before,strategies(self.k)):
            np.testing.assert_array_equal(a[:2471],c[:2471])
            np.testing.assert_array_equal(b[:2471],d[:2471])

if __name__=='__main__':
    unittest.main()
