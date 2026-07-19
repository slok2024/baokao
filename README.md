山东省志愿投档数据分析、检索与预测系统

https://gaokao.helloworld2024.workers.dev/

1、进入cf中创建名为shandong_volunteer的D1数据库

2、通过命令上传数据库到cf的D1里面

npx wrangler d1 execute shandong_volunteer --remote --file=./init.sql

3、代码部署到cf works里，绑定D1，变量名DB

注：因为2026年山东投档表没有了计划数相关数据，导致2026年相关计划数的功能无效。


<img width="1920" height="1294" alt="image" src="https://github.com/user-attachments/assets/2c386b17-5c55-4684-b116-13fe9d27e08f" />

<img width="1920" height="942" alt="image" src="https://github.com/user-attachments/assets/b49214d6-b855-4ea6-aea5-13e94fa083c2" />

<img width="1920" height="942" alt="image" src="https://github.com/user-attachments/assets/cd1cb4fd-ac21-49ea-9e2f-4ac3d22d17b5" />
