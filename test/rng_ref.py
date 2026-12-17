import numpy as np, json, sys
out={}
for seed in (610912494, 25954821, 3062155138, 0, 7):
    r=np.random.default_rng(seed); z=r.standard_normal((1,192,2400)).astype(np.float32); dp=r.standard_normal((1,2,400)).astype(np.float32)
    out[str(seed)]={"z_head":z.ravel()[:6].tolist(),"z_tail":z.ravel()[-3:].tolist(),"z_sum":float(z.astype(np.float64).sum()),"dp_head":dp.ravel()[:4].tolist(),"dp_sum":float(dp.astype(np.float64).sum()),"z_mid":z.ravel()[1000000:1000003].tolist()}
json.dump(out,open(sys.argv[1],"w"))
